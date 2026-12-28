import { db } from './db'
import type { OutboxOperation } from './types'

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
