import { describe, it, expect } from 'vitest'
import {
  expand_yearly_to_year,
  event_subtitle,
  countdown_label,
  build_upcoming_reminders,
} from '../lib/calendar'
import type { CalendarEvent } from '../lib/types'

// ── expand_yearly_to_year ─────────────────────────────────────────────────────

describe('expand_yearly_to_year', () => {
  it('expands a normal date to the given year', () => {
    expect(expand_yearly_to_year('2000-03-15', 2026)).toBe('2026-03-15')
  })

  it('expands Feb 29 to Feb 29 in a leap year', () => {
    expect(expand_yearly_to_year('2000-02-29', 2024)).toBe('2024-02-29')
  })

  it('clamps Feb 29 to Feb 28 in a non-leap year', () => {
    expect(expand_yearly_to_year('2000-02-29', 2025)).toBe('2025-02-28')
    expect(expand_yearly_to_year('2000-02-29', 2026)).toBe('2026-02-28')
    expect(expand_yearly_to_year('2000-02-29', 2100)).toBe('2100-02-28') // divisible by 100, not leap
  })

  it('handles Dec 31', () => {
    expect(expand_yearly_to_year('1990-12-31', 2026)).toBe('2026-12-31')
  })
})

// ── event_subtitle ────────────────────────────────────────────────────────────

function make_event(overrides: Partial<CalendarEvent>): CalendarEvent {
  return {
    id: 'test-id', createdAt: '', updatedAt: '', deletedAt: null, schemaVersion: 1,
    title: 'Test', date: '2000-01-01', type: 'other', category: null,
    repeat: 'none', startYear: null, reminderOffsets: [],
    giftNotes: '', notes: '', rruleString: null,
    ...overrides,
  }
}

describe('event_subtitle', () => {
  it('returns null when startYear is not set', () => {
    const ev = make_event({ type: 'birthday', startYear: null })
    expect(event_subtitle(ev, 2026)).toBeNull()
  })

  it('returns null when the computed count is zero or negative', () => {
    const ev = make_event({ type: 'birthday', startYear: 2026 })
    expect(event_subtitle(ev, 2026)).toBeNull()
    expect(event_subtitle(ev, 2025)).toBeNull()
  })

  it('returns "Turning N" for birthdays', () => {
    const ev = make_event({ type: 'birthday', startYear: 1990 })
    expect(event_subtitle(ev, 2026)).toBe('Turning 36')
  })

  it('returns "Nth anniversary" for anniversaries', () => {
    const ev = make_event({ type: 'anniversary', startYear: 2015 })
    expect(event_subtitle(ev, 2026)).toBe('11th anniversary')
    expect(event_subtitle(ev, 2016)).toBe('1st anniversary')
    expect(event_subtitle(ev, 2017)).toBe('2nd anniversary')
    expect(event_subtitle(ev, 2018)).toBe('3rd anniversary')
    expect(event_subtitle(ev, 2019)).toBe('4th anniversary')
  })

  it('returns null for special / other events regardless of startYear', () => {
    const ev = make_event({ type: 'special', startYear: 2010 })
    expect(event_subtitle(ev, 2026)).toBeNull()
  })
})

// ── countdown_label ───────────────────────────────────────────────────────────

describe('countdown_label', () => {
  it('returns "Today" when dates match', () => {
    expect(countdown_label('2026-01-10', '2026-01-10')).toBe('Today')
  })

  it('returns "X days to go" for future dates', () => {
    expect(countdown_label('2026-01-15', '2026-01-10')).toBe('5 days to go')
    expect(countdown_label('2026-01-11', '2026-01-10')).toBe('1 day to go')
  })

  it('returns null for past dates', () => {
    expect(countdown_label('2026-01-01', '2026-01-10')).toBeNull()
  })
})

// ── build_upcoming_reminders ──────────────────────────────────────────────────

describe('build_upcoming_reminders', () => {
  const today = new Date('2026-01-10T12:00:00Z')

  it('returns a reminder for an event within the horizon', () => {
    const ev = make_event({
      id: 'ev1', title: "Mom's Birthday",
      date: '2026-01-15', type: 'birthday',
      repeat: 'none', reminderOffsets: [1440],  // 1 day before
    })
    const reminders = build_upcoming_reminders([ev], today, 14)
    expect(reminders.length).toBe(1)
    // fire_at should be 2026-01-14 00:00:00 UTC (1440 min before midnight of Jan 15)
    expect(reminders[0].fire_at.toISOString()).toBe('2026-01-14T00:00:00.000Z')
    expect(reminders[0].event_id).toBe('ev1')
  })

  it('skips events whose fire_at is in the past', () => {
    const ev = make_event({
      date: '2026-01-05', type: 'birthday',
      repeat: 'none', reminderOffsets: [1440],
    })
    const reminders = build_upcoming_reminders([ev], today, 14)
    expect(reminders.length).toBe(0)
  })

  it('skips events beyond the horizon', () => {
    const ev = make_event({
      date: '2026-02-28', type: 'other',
      repeat: 'none', reminderOffsets: [1440],
    })
    const reminders = build_upcoming_reminders([ev], today, 14)
    expect(reminders.length).toBe(0)
  })

  it('expands yearly events to the current year', () => {
    // base date in 2000; yearly repeat; event falls 2026-01-18 (within 14-day horizon)
    const ev = make_event({
      id: 'ev2', title: 'Wedding',
      date: '2000-01-18', type: 'anniversary',
      repeat: 'yearly', startYear: 2000, reminderOffsets: [1440],
    })
    const reminders = build_upcoming_reminders([ev], today, 14)
    expect(reminders.length).toBe(1)
    expect(reminders[0].fire_at.toISOString()).toBe('2026-01-17T00:00:00.000Z')
  })

  it('handles multiple offsets on a single event', () => {
    const ev = make_event({
      date: '2026-01-20', type: 'birthday',
      repeat: 'none', reminderOffsets: [1440, 2880],
    })
    const reminders = build_upcoming_reminders([ev], today, 14)
    expect(reminders.length).toBe(2)
  })

  it('returns no reminders for an event with no offsets', () => {
    const ev = make_event({ date: '2026-01-15', repeat: 'none', reminderOffsets: [] })
    expect(build_upcoming_reminders([ev], today, 14).length).toBe(0)
  })
})
