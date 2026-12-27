import { describe, it, expect, beforeEach } from 'vitest'
import 'fake-indexeddb/auto'
import { AppDB, newRecord, softDelete, restore, live } from '../lib/db'
import type { CalendarEvent } from '../lib/types'

// Fresh DB for each test
function makeDb() {
  return new AppDB(`test-${crypto.randomUUID()}`)
}

describe('newRecord', () => {
  it('populates id, createdAt, updatedAt, deletedAt, schemaVersion', () => {
    const r = newRecord<CalendarEvent>({
      title: 'Test', date: '2026-01-01', type: 'birthday',
      category: null, repeat: 'none', startYear: null,
      reminderOffsets: [], giftNotes: '', notes: '', rruleString: null,
    })
    expect(r.id).toBeTruthy()
    expect(r.createdAt).toBeTruthy()
    expect(r.updatedAt).toBeTruthy()
    expect(r.deletedAt).toBeNull()
    expect(r.schemaVersion).toBe(1)
  })

  it('generates unique IDs', () => {
    const a = newRecord<CalendarEvent>({ title: 'A', date: '2026-01-01', type: 'birthday', category: null, repeat: 'none', startYear: null, reminderOffsets: [], giftNotes: '', notes: '', rruleString: null })
    const b = newRecord<CalendarEvent>({ title: 'B', date: '2026-01-01', type: 'birthday', category: null, repeat: 'none', startYear: null, reminderOffsets: [], giftNotes: '', notes: '', rruleString: null })
    expect(a.id).not.toBe(b.id)
  })
})

describe('soft delete and restore', () => {
  let db: AppDB
  beforeEach(() => { db = makeDb() })

  it('soft delete sets deletedAt, record still exists', async () => {
    const ev = newRecord<CalendarEvent>({ title: 'Birthday', date: '2026-05-01', type: 'birthday', category: null, repeat: 'yearly', startYear: 1990, reminderOffsets: [1440], giftNotes: '', notes: '', rruleString: null })
    await db.events.put(ev)

    await softDelete(db.events, ev.id)
    const fetched = await db.events.get(ev.id)
    expect(fetched).toBeDefined()
    expect(fetched!.deletedAt).not.toBeNull()
  })

  it('live() excludes soft-deleted records', async () => {
    const ev1 = newRecord<CalendarEvent>({ title: 'Keep', date: '2026-05-01', type: 'birthday', category: null, repeat: 'none', startYear: null, reminderOffsets: [], giftNotes: '', notes: '', rruleString: null })
    const ev2 = newRecord<CalendarEvent>({ title: 'Delete me', date: '2026-05-02', type: 'other', category: null, repeat: 'none', startYear: null, reminderOffsets: [], giftNotes: '', notes: '', rruleString: null })
    await db.events.bulkPut([ev1, ev2])
    await softDelete(db.events, ev2.id)

    const all = await live(db.events).toArray()
    expect(all.length).toBe(1)
    expect(all[0].title).toBe('Keep')
  })

  it('restore clears deletedAt', async () => {
    const ev = newRecord<CalendarEvent>({ title: 'Test', date: '2026-05-01', type: 'other', category: null, repeat: 'none', startYear: null, reminderOffsets: [], giftNotes: '', notes: '', rruleString: null })
    await db.events.put(ev)
    await softDelete(db.events, ev.id)
    await restore(db.events, ev.id)

    const fetched = await db.events.get(ev.id)
    expect(fetched!.deletedAt).toBeNull()
  })
})
