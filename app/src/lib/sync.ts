import {
  doc, collection, query, where, orderBy, getDocs, onSnapshot, writeBatch,
} from 'firebase/firestore'
import { deflateSync, inflateSync } from 'fflate'
import { remote_db } from './firebase'
import { encrypt_bytes, decrypt_bytes } from './crypto'
import { db } from './db'
import { get_or_create_device_id } from './notifications'
import type { Table } from 'dexie'
import type { OutboxOperation } from './types'

const MAX_RETRY = 10
const BASE_DELAY_MS = 5_000

function next_retry_at(retry_count: number): string {
  const delay = Math.min(BASE_DELAY_MS * Math.pow(2, retry_count), 300_000)
  return new Date(Date.now() + delay).toISOString()
}

// ── Settings helpers ──────────────────────────────────────────────────────────

async function get_last_pulled_at(): Promise<string> {
  const row = await db.settings.get('sync_last_pulled_at')
  return (row?.value as string | undefined) ?? '1970-01-01T00:00:00.000Z'
}

async function set_last_pulled_at(ts: string): Promise<void> {
  await db.settings.put({ key: 'sync_last_pulled_at', value: ts })
}

// ── Table map ─────────────────────────────────────────────────────────────────

interface SyncRecord extends Record<string, unknown> {
  id: string
  updatedAt: string
}
type AnyTable = Table<SyncRecord>

// Maps the tableName string from a batch payload to its Dexie table object.
// Used by pull_new_batches to apply incoming records.
const TABLE_MAP: Record<string, AnyTable> = {
  accounts:              db.accounts              as unknown as AnyTable,
  loans:                 db.loans                 as unknown as AnyTable,
  fds:                   db.fds                   as unknown as AnyTable,
  rds:                   db.rds                   as unknown as AnyTable,
  investments:           db.investments           as unknown as AnyTable,
  insurances:            db.insurances            as unknown as AnyTable,
  cardEmis:              db.cardEmis              as unknown as AnyTable,
  transactions:          db.transactions          as unknown as AnyTable,
  recurringTransactions: db.recurringTransactions as unknown as AnyTable,
  incomeSources:         db.incomeSources         as unknown as AnyTable,
  bills:                 db.bills                 as unknown as AnyTable,
  subscriptions:         db.subscriptions         as unknown as AnyTable,
  yearlyExpenses:        db.yearlyExpenses        as unknown as AnyTable,
  budgets:               db.budgets               as unknown as AnyTable,
  goals:                 db.goals                 as unknown as AnyTable,
  events:                db.events                as unknown as AnyTable,
  dayNotes:              db.dayNotes              as unknown as AnyTable,
  tasks:                 db.tasks                 as unknown as AnyTable,
  categories:            db.categories            as unknown as AnyTable,
}

// ── Outbox write ──────────────────────────────────────────────────────────────

export async function enqueue_outbox(
  table_name: string,
  record_id: string,
  operation: OutboxOperation,
  payload: unknown,
): Promise<void> {
  const now = new Date().toISOString()
  await db.outbox.add({
    id: crypto.randomUUID(),
    recordId: record_id,
    tableName: table_name,
    operation,
    payload,
    createdAt: now,
    retryCount: 0,
    nextRetryAt: now,
    dead: false,
  })
}

// ── Outbox flush (push) ───────────────────────────────────────────────────────

// Coalesces all pending outbox items into ONE Firestore document per flush.
// Valid paths: users/{uid}/batches/{batchId} (4 segments) ✓
//              users/{uid}/sync/head          (4 segments) ✓
export async function flush_outbox(uid: string, data_key: CryptoKey): Promise<number> {
  const now = new Date().toISOString()

  const pending = await db.outbox
    .where('nextRetryAt').belowOrEqual(now)
    .filter(item => !item.dead)
    .toArray()

  if (pending.length === 0) return 0

  const device_id = get_or_create_device_id()

  try {
    const batch_payload = {
      deviceId: device_id,
      items: pending.map(item => ({
        tableName: item.tableName,
        recordId:  item.recordId,
        operation: item.operation,
        record:    item.payload,
      })),
    }

    const json_bytes = new TextEncoder().encode(JSON.stringify(batch_payload))
    // fflate returns Uint8Array<ArrayBufferLike>; cast to the concrete variant for encrypt_bytes
    const compressed = deflateSync(json_bytes) as unknown as Uint8Array<ArrayBuffer>
    const { c, iv }  = await encrypt_bytes(compressed, data_key)

    const batch_id   = crypto.randomUUID()
    const fb         = writeBatch(remote_db)

    fb.set(doc(remote_db, 'users', uid, 'batches', batch_id), {
      createdAt: now,
      deviceId:  device_id,
      itemCount: pending.length,
      iv,
      c,
    })

    // Update head atomically so other devices receive the snapshot change
    fb.set(
      doc(remote_db, 'users', uid, 'sync', 'head'),
      { latestBatchAt: now },
      { merge: true },
    )

    await fb.commit()
    await db.outbox.bulkDelete(pending.map(i => i.id))
    return pending.length
  } catch (err) {
    await Promise.all(pending.map(item => {
      const new_count = item.retryCount + 1
      return db.outbox.update(item.id, {
        retryCount:  new_count,
        nextRetryAt: next_retry_at(new_count),
        dead:        new_count >= MAX_RETRY,
      })
    }))
    throw err
  }
}

// ── Pull (receive from other devices) ────────────────────────────────────────

export async function pull_new_batches(uid: string, data_key: CryptoKey): Promise<number> {
  const since     = await get_last_pulled_at()
  const my_device = get_or_create_device_id()

  const snap = await getDocs(
    query(
      collection(remote_db, 'users', uid, 'batches'),
      where('createdAt', '>', since),
      orderBy('createdAt', 'asc'),
    )
  )

  if (snap.empty) return 0

  let applied   = 0
  let latest_at = since

  for (const batch_doc of snap.docs) {
    const data       = batch_doc.data()
    const created_at = data['createdAt'] as string

    if (created_at > latest_at) latest_at = created_at

    // Skip batches sent by this device — the data is already local
    if (data['deviceId'] === my_device) continue

    try {
      const compressed = await decrypt_bytes(
        data['c']  as string,
        data['iv'] as string,
        data_key,
      )
      const json    = new TextDecoder().decode(inflateSync(compressed))
      const payload = JSON.parse(json) as {
        items: Array<{ tableName: string; recordId: string; record: SyncRecord }>
      }

      for (const item of payload.items) {
        const table = TABLE_MAP[item.tableName]
        if (!table) continue

        const local     = await table.get(item.recordId)
        const remote_at = item.record.updatedAt ?? ''
        const local_at  = local?.updatedAt ?? ''

        // Last-writer-wins: only apply if the remote version is newer
        if (remote_at > local_at) {
          await table.put(item.record)
          applied++
        }
      }
    } catch (e) {
      console.error('sync: failed to apply batch', batch_doc.id, e)
    }
  }

  await set_last_pulled_at(latest_at)
  return applied
}

// ── Head listener ─────────────────────────────────────────────────────────────

// Subscribes to users/{uid}/sync/head and calls on_new_batch() when another
// device has pushed. The caller is responsible for debouncing concurrent runs.
export function listen_for_head_changes(
  uid: string,
  on_new_batch: () => void,
): () => void {
  const head_ref = doc(remote_db, 'users', uid, 'sync', 'head')

  return onSnapshot(
    head_ref,
    (snap) => {
      if (!snap.exists()) return
      const latest = snap.data()?.latestBatchAt as string | undefined
      if (!latest) return
      void get_last_pulled_at().then(since => {
        if (latest > since) on_new_batch()
      })
    },
    () => { /* ignore snapshot errors — will retry on next flush cycle */ }
  )
}
