import { describe, it, expect } from 'vitest'
import { tasks_due_on, task_streak } from '../lib/tasks'
import type { Task, TaskLog } from '../lib/types'

function base_task(overrides: Partial<Task> = {}): Task {
  return {
    id: 't1', createdAt: '', updatedAt: '', deletedAt: null, schemaVersion: 1,
    title: 'Test task',
    rruleString: null,
    time: null,
    priority: 'medium',
    category: null,
    active: true,
    ...overrides,
  }
}

function base_log(task_id: string, date: string, status: 'done' | 'skipped'): TaskLog {
  return {
    id: `log_${task_id}_${date}`, createdAt: '', updatedAt: '', deletedAt: null, schemaVersion: 1,
    taskId: task_id, date, status, note: '',
  }
}

const MON = '2026-01-05'   // Monday
const TUE = '2026-01-06'   // Tuesday
const WED = '2026-01-07'   // Wednesday
const SAT = '2026-01-10'   // Saturday

// ── tasks_due_on ──────────────────────────────────────────────────────────────

describe('tasks_due_on — null rrule (every day)', () => {
  it('appears on any date', () => {
    const task = base_task({ rruleString: null })
    expect(tasks_due_on([task], MON)).toHaveLength(1)
    expect(tasks_due_on([task], SAT)).toHaveLength(1)
  })

  it('excludes inactive tasks', () => {
    const task = base_task({ rruleString: null, active: false })
    expect(tasks_due_on([task], MON)).toHaveLength(0)
  })
})

describe('tasks_due_on — FREQ=DAILY', () => {
  it('appears on consecutive days', () => {
    const task = base_task({ rruleString: 'FREQ=DAILY' })
    expect(tasks_due_on([task], MON)).toHaveLength(1)
    expect(tasks_due_on([task], TUE)).toHaveLength(1)
    expect(tasks_due_on([task], SAT)).toHaveLength(1)
  })
})

describe('tasks_due_on — FREQ=WEEKLY;BYDAY=MO', () => {
  it('appears only on Monday', () => {
    const task = base_task({ rruleString: 'FREQ=WEEKLY;BYDAY=MO' })
    expect(tasks_due_on([task], MON)).toHaveLength(1)   // Monday
    expect(tasks_due_on([task], TUE)).toHaveLength(0)   // Tuesday
    expect(tasks_due_on([task], SAT)).toHaveLength(0)   // Saturday
  })
})

describe('tasks_due_on — FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR (weekdays)', () => {
  it('appears on weekdays but not Saturday', () => {
    const task = base_task({ rruleString: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR' })
    expect(tasks_due_on([task], MON)).toHaveLength(1)
    expect(tasks_due_on([task], WED)).toHaveLength(1)
    expect(tasks_due_on([task], SAT)).toHaveLength(0)
  })
})

describe('tasks_due_on — FREQ=MONTHLY;BYMONTHDAY=15', () => {
  it('appears on the 15th only', () => {
    const task = base_task({ rruleString: 'FREQ=MONTHLY;BYMONTHDAY=15' })
    expect(tasks_due_on([task], '2026-01-15')).toHaveLength(1)
    expect(tasks_due_on([task], '2026-01-14')).toHaveLength(0)
    expect(tasks_due_on([task], '2026-02-15')).toHaveLength(1)
  })
})

// ── task_streak ───────────────────────────────────────────────────────────────

const TODAY = '2026-01-10'

describe('task_streak — null rrule (daily)', () => {
  const task = base_task({ rruleString: null })

  it('returns 0 when no logs', () => {
    expect(task_streak(task, [], TODAY)).toBe(0)
  })

  it('counts consecutive done logs', () => {
    const logs = [
      base_log('t1', '2026-01-10', 'done'),
      base_log('t1', '2026-01-09', 'done'),
      base_log('t1', '2026-01-08', 'done'),
    ]
    expect(task_streak(task, logs, TODAY)).toBe(3)
  })

  it('skipped does not break the streak', () => {
    const logs = [
      base_log('t1', '2026-01-10', 'done'),
      base_log('t1', '2026-01-09', 'done'),
      base_log('t1', '2026-01-08', 'skipped'),
      base_log('t1', '2026-01-07', 'done'),
    ]
    expect(task_streak(task, logs, TODAY)).toBe(4)
  })

  it('gap breaks the streak', () => {
    const logs = [
      base_log('t1', '2026-01-10', 'done'),
      // 2026-01-09 missing — gap
      base_log('t1', '2026-01-08', 'done'),
    ]
    expect(task_streak(task, logs, TODAY)).toBe(1)
  })

  it('today has no log yet — counts from yesterday', () => {
    const logs = [
      base_log('t1', '2026-01-09', 'done'),
      base_log('t1', '2026-01-08', 'done'),
    ]
    // today (10th) has no log yet — does not break streak; counts from 9th
    expect(task_streak(task, logs, TODAY)).toBe(2)
  })
})

describe('task_streak — weekly task (FREQ=WEEKLY;BYDAY=SA)', () => {
  const task = base_task({ rruleString: 'FREQ=WEEKLY;BYDAY=SA' })

  it('counts consecutive Saturday logs', () => {
    const logs = [
      base_log('t1', '2026-01-10', 'done'),   // Sat
      base_log('t1', '2026-01-03', 'done'),   // Sat prior
    ]
    expect(task_streak(task, logs, TODAY)).toBe(2)
  })

  it('missed Saturday breaks streak', () => {
    const logs = [
      base_log('t1', '2026-01-10', 'done'),   // Sat
      // 2026-01-03 not logged
      base_log('t1', '2025-12-27', 'done'),   // Sat before
    ]
    expect(task_streak(task, logs, TODAY)).toBe(1)
  })
})
