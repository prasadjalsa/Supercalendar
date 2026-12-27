import { doc, setDoc } from 'firebase/firestore'
import { remote_db } from './firebase'
import { encrypt_json } from './crypto'
import { db } from './db'
import type { OutboxOperation } from './types'

const MAX_RETRY = 10
const BASE_DELAY_MS = 5_000

function next_retry_at(retry_count: number): string {
  // Exponential backoff capped at 24 hours
  const delay = Math.min(BASE_DELAY_MS * Math.pow(2, retry_count), 86_400_000)
  return new Date(Date.now() + delay).toISOString()
}

// Call this whenever a local record is written so it gets synced to Firestore.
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
    nextRetryAt: now,  // ready immediately
    dead: false,
  })
}

// Encrypts and pushes all pending outbox items to Firestore.
// Returns the number of items successfully synced.
export async function flush_outbox(uid: string, data_key: CryptoKey): Promise<number> {
  const now = new Date().toISOString()

  const pending = await db.outbox
    .where('nextRetryAt').belowOrEqual(now)
    .filter(item => !item.dead)
    .toArray()

  if (pending.length === 0) return 0

  let synced = 0
  for (const item of pending) {
    try {
      const record_ref = doc(remote_db, 'users', uid, 'data', item.tableName, item.recordId)
      const record = item.payload as { updatedAt?: string; deletedAt?: string | null }

      if (item.operation === 'upsert') {
        const { c, iv } = await encrypt_json(item.payload, data_key)
        await setDoc(record_ref, {
          c,
          iv,
          updatedAt: record.updatedAt ?? now,
          deletedAt: record.deletedAt ?? null,
        })
      } else {
        // Tombstone so other devices know to delete this record
        const { c, iv } = await encrypt_json({ deletedAt: now }, data_key)
        await setDoc(record_ref, { c, iv, updatedAt: now, deletedAt: now })
      }

      await db.outbox.delete(item.id)
      synced++
    } catch {
      const new_retry_count = item.retryCount + 1
      await db.outbox.update(item.id, {
        retryCount: new_retry_count,
        nextRetryAt: next_retry_at(new_retry_count),
        dead: new_retry_count >= MAX_RETRY,
      })
    }
  }

  return synced
}
