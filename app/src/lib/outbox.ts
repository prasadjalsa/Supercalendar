import { db } from './db'
import type { OutboxOperation, OutboxItem } from './types'

// Writes a record to the local outbox so sync.ts can push it to Firestore.
// Imported by money.ts and calendar.ts — this module must NOT import firebase.ts
// so that unit tests for calendar/money functions can run without a Firebase key.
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

// Clears the outbox and re-enqueues every record currently in Dexie as an
// 'upsert'. Call this once to bootstrap sync when a device has local data
// that was saved before the outbox was wired up.
export async function enqueue_all_local_data(): Promise<number> {
  await db.outbox.clear()

  const now = new Date().toISOString()
  type AnyRec = { id: string } & Record<string, unknown>

  const [
    accounts, loans, fds, rds, card_emis,
    income_sources, events, day_notes, tasks, task_logs,
    investments, bills,
  ] = await Promise.all([
    db.accounts.toArray(),
    db.loans.toArray(),
    db.fds.toArray(),
    db.rds.toArray(),
    db.cardEmis.toArray(),
    db.incomeSources.toArray(),
    db.events.toArray(),
    db.dayNotes.toArray(),
    db.tasks.toArray(),
    db.taskLogs.toArray(),
    db.investments.toArray(),
    db.bills.toArray(),
  ])

  const sources: Array<[string, AnyRec[]]> = [
    ['accounts',      accounts       as unknown as AnyRec[]],
    ['loans',         loans          as unknown as AnyRec[]],
    ['fds',           fds            as unknown as AnyRec[]],
    ['rds',           rds            as unknown as AnyRec[]],
    ['cardEmis',      card_emis      as unknown as AnyRec[]],
    ['incomeSources', income_sources as unknown as AnyRec[]],
    ['events',        events         as unknown as AnyRec[]],
    ['dayNotes',      day_notes      as unknown as AnyRec[]],
    ['tasks',         tasks          as unknown as AnyRec[]],
    ['taskLogs',      task_logs      as unknown as AnyRec[]],
    ['investments',   investments    as unknown as AnyRec[]],
    ['bills',         bills          as unknown as AnyRec[]],
  ]

  const items: OutboxItem[] = sources.flatMap(([table_name, records]) =>
    records.map((record): OutboxItem => ({
      id: crypto.randomUUID(),
      recordId:  record.id,
      tableName: table_name,
      operation: 'upsert',
      payload:   record,
      createdAt: now,
      retryCount: 0,
      nextRetryAt: now,
      dead: false,
    }))
  )

  if (items.length > 0) await db.outbox.bulkAdd(items)
  return items.length
}
