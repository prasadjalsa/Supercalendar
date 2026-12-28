import { db, newRecord, softDelete, live } from './db'
import { enqueue_outbox } from './outbox'
import type { CalendarEvent, DayNote, EventType, FinancialDate, FinancialDateKind } from './types'

// ── Colors ────────────────────────────────────────────────────────────────────

export const EVENT_COLORS: Record<EventType, string> = {
  birthday:    '#f97316',  // orange
  anniversary: '#ec4899',  // pink
  special:     '#8b5cf6',  // violet
  other:       '#6b7280',  // gray
}

// ── Leap-year-safe yearly expansion ──────────────────────────────────────────

function is_leap_year(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

// Returns the YYYY-MM-DD for a base date expanded to the given year.
// Handles Feb 29 → Feb 28 on non-leap years.
export function expand_yearly_to_year(base_date: string, year: number): string {
  const [, mm, dd] = base_date.split('-').map(Number)
  if (mm === 2 && dd === 29 && !is_leap_year(year)) {
    return `${year}-02-28`
  }
  return `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`
}

// ── Event labels ──────────────────────────────────────────────────────────────

function ordinal(n: number): string {
  if (n >= 11 && n <= 13) return `${n}th`
  const v = n % 10
  const sfx = ['th', 'st', 'nd', 'rd']
  return `${n}${sfx[v] ?? sfx[0]}`
}

// Returns a subtitle like "Turning 65" or "10th Anniversary" (null if no startYear).
export function event_subtitle(event: CalendarEvent, year: number): string | null {
  if (!event.startYear) return null
  const n = year - event.startYear
  if (n <= 0) return null
  if (event.type === 'birthday') return `Turning ${n}`
  if (event.type === 'anniversary') return `${ordinal(n)} anniversary`
  return null
}

// Returns "X days to go" or "Today" for a future/present event (null if past).
export function countdown_label(date_str: string, today_str: string): string | null {
  if (date_str === today_str) return 'Today'
  const diff = Math.round(
    (new Date(date_str).getTime() - new Date(today_str).getTime()) / 86_400_000,
  )
  if (diff > 0) return `${diff} day${diff === 1 ? '' : 's'} to go`
  return null
}

// ── Upcoming reminders (pure, no Firebase) ────────────────────────────────────

export interface UpcomingReminder {
  event_id: string
  title: string
  body: string
  fire_at: Date
}

export function build_upcoming_reminders(
  events: CalendarEvent[],
  today: Date,
  days_ahead = 14,
): UpcomingReminder[] {
  const horizon = new Date(today.getTime() + days_ahead * 86_400_000)
  const result: UpcomingReminder[] = []
  const y = today.getFullYear()

  for (const ev of events) {
    if (ev.reminderOffsets.length === 0) continue

    // For yearly events check two years to catch events near the year boundary.
    const years = ev.repeat === 'yearly' ? [y, y + 1] : [0]

    for (const year of years) {
      const date_str = year > 0 ? expand_yearly_to_year(ev.date, year) : ev.date
      // fireAt uses midnight UTC of the event date as the reference point.
      const event_midnight = new Date(date_str + 'T00:00:00Z')

      for (const offset_min of ev.reminderOffsets) {
        const fire_at = new Date(event_midnight.getTime() - offset_min * 60_000)
        if (fire_at > today && fire_at <= horizon) {
          const sub = year > 0 ? event_subtitle(ev, year) : null
          const body = sub ?? `Reminder: ${ev.title}`
          result.push({ event_id: ev.id, title: ev.title, body, fire_at })
        }
      }
    }
  }

  return result
}

// Default reminder offsets (in minutes) per financial date kind.
const FIN_REMINDER_OFFSETS: Partial<Record<FinancialDateKind, number>> = {
  loan_emi:        1440,  // 1 day before
  rd_debit:        1440,
  bill_due:        1440,
  card_due:        2880,  // 2 days before — extra buffer for CC payment
  card_emi:        1440,
  card_statement:     0,  // notify on close date (time to review bill)
  fd_maturity:   10080,  // 7 days before
  rd_maturity:   10080,
  sip:            1440,
  income:            0,  // notify on the day itself
}

export function build_financial_reminders(
  fin_dates: FinancialDate[],
  today: Date,
  days_ahead = 14,
  currency_symbol = '₹',
): UpcomingReminder[] {
  const horizon = new Date(today.getTime() + days_ahead * 86_400_000)
  const result: UpcomingReminder[] = []

  for (const fd of fin_dates) {
    const offset_min = FIN_REMINDER_OFFSETS[fd.kind]
    if (offset_min === undefined) continue
    const event_midnight = new Date(fd.date + 'T00:00:00Z')
    const fire_at = new Date(event_midnight.getTime() - offset_min * 60_000)
    if (fire_at > today && fire_at <= horizon) {
      const amount = parseFloat(fd.amount)
      const body = amount > 0
        ? `${currency_symbol}${amount.toLocaleString('en-IN', { maximumFractionDigits: 0 })} due on ${fd.date}`
        : `Due on ${fd.date}`
      result.push({
        event_id: `fin_${fd.kind}_${fd.sourceId}`,
        title: fd.label,
        body,
        fire_at,
      })
    }
  }

  return result
}

// Returns the YYYY-MM-DD for a yearly event's next occurrence on or after today.
export function next_yearly_occurrence(base_date: string, today: string): string {
  const this_year = parseInt(today.slice(0, 4))
  const this_year_date = expand_yearly_to_year(base_date, this_year)
  return this_year_date >= today ? this_year_date : expand_yearly_to_year(base_date, this_year + 1)
}

// ── Month / date queries ──────────────────────────────────────────────────────

// Returns all events for the given year/month, with yearly events expanded
// to that year (the .date field is replaced with the expanded YYYY-MM-DD).
export async function list_events_for_month(
  year: number,
  month: number,
): Promise<CalendarEvent[]> {
  const prefix = `${year}-${String(month).padStart(2, '0')}`
  const all = await live(db.events).toArray()
  const result: CalendarEvent[] = []

  for (const ev of all) {
    if (ev.repeat === 'yearly') {
      const expanded = expand_yearly_to_year(ev.date, year)
      if (expanded.startsWith(prefix)) {
        result.push({ ...ev, date: expanded })
      }
    } else {
      if (ev.date.startsWith(prefix)) {
        result.push(ev)
      }
    }
  }

  return result
}

export async function list_events_for_date(date_str: string): Promise<CalendarEvent[]> {
  const year  = parseInt(date_str.slice(0, 4))
  const month = parseInt(date_str.slice(5, 7))
  const events = await list_events_for_month(year, month)
  return events.filter(ev => ev.date === date_str)
}

// ── Day notes ─────────────────────────────────────────────────────────────────

export async function get_day_note(date_str: string): Promise<DayNote | undefined> {
  return db.dayNotes
    .where('date').equals(date_str)
    .filter(r => r.deletedAt === null)
    .first()
}

export async function save_day_note_text(date_str: string, text: string): Promise<void> {
  const existing = await get_day_note(date_str)
  const now = new Date().toISOString()
  if (existing) {
    await db.dayNotes.update(existing.id, { text, updatedAt: now })
    const updated = await db.dayNotes.get(existing.id)
    if (updated) await enqueue_outbox('dayNotes', existing.id, 'upsert', updated)
  } else {
    const note = newRecord<DayNote>({
      date: date_str,
      text,
      checklist: [],
      mood: null,
      tags: [],
      attachments: [],
    })
    await db.dayNotes.put(note)
    await enqueue_outbox('dayNotes', note.id, 'upsert', note)
  }
}

// ── Event CRUD ────────────────────────────────────────────────────────────────

export async function save_event_local(event: CalendarEvent): Promise<void> {
  const record = { ...event, updatedAt: new Date().toISOString() }
  await db.events.put(record)
  await enqueue_outbox('events', event.id, 'upsert', record)
}

export async function delete_event_local(id: string): Promise<void> {
  await softDelete(db.events, id)
  const record = await db.events.get(id)
  if (record) await enqueue_outbox('events', id, 'delete', record)
}
