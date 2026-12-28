import { addDays, format } from 'date-fns'
import { RRule } from 'rrule'
import { db, newRecord, softDelete, live } from './db'
import { enqueue_outbox } from './outbox'
import type { UpcomingReminder } from './calendar'
import type { Task, TaskLog } from './types'

// ── CRUD ──────────────────────────────────────────────────────────────────────

export async function save_task(task: Task): Promise<void> {
  const record = { ...task, updatedAt: new Date().toISOString() }
  await db.tasks.put(record)
  await enqueue_outbox('tasks', task.id, 'upsert', record)
}

export async function delete_task(id: string): Promise<void> {
  await softDelete(db.tasks, id)
  const record = await db.tasks.get(id)
  if (record) await enqueue_outbox('tasks', id, 'delete', record)
}

export async function list_tasks(): Promise<Task[]> {
  return live(db.tasks).toArray()
}

// Upserts a task log — updates in place if a log already exists for (taskId, date).
export async function save_task_log(log: TaskLog): Promise<void> {
  const existing = await get_task_log(log.taskId, log.date)
  const now = new Date().toISOString()
  if (existing) {
    await db.taskLogs.update(existing.id, { status: log.status, note: log.note, updatedAt: now })
    const updated = await db.taskLogs.get(existing.id)
    if (updated) await enqueue_outbox('taskLogs', existing.id, 'upsert', updated)
  } else {
    const record = { ...log, updatedAt: now }
    await db.taskLogs.put(record)
    await enqueue_outbox('taskLogs', log.id, 'upsert', record)
  }
}

export async function get_task_log(task_id: string, date: string): Promise<TaskLog | undefined> {
  return db.taskLogs
    .where('taskId').equals(task_id)
    .filter(r => r.date === date && r.deletedAt === null)
    .first()
}

export async function list_task_logs_for_task(task_id: string): Promise<TaskLog[]> {
  return db.taskLogs
    .where('taskId').equals(task_id)
    .filter(r => r.deletedAt === null)
    .toArray()
}

// ── Pure logic (no Dexie) ──────────────────────────────────────────────────────

// Returns tasks whose rrule fires on `date`.
// rruleString === null means the task fires every day.
export function tasks_due_on(tasks: Task[], date: string): Task[] {
  return tasks.filter(task => {
    if (!task.active) return false
    if (task.rruleString === null) return true
    try {
      const rule = RRule.fromString(task.rruleString)
      const start = new Date(date + 'T00:00:00Z')
      const end   = new Date(date + 'T23:59:59Z')
      const ranged = new RRule({ ...rule.origOptions, dtstart: start })
      return ranged.between(start, end, true).length > 0
    } catch {
      return false
    }
  })
}

// Streak = consecutive firing dates (most recent first) where the task has a log
// (done OR skipped). A due date with no log breaks the streak.
// Today's missing log does not break the streak — counts backwards from most-recent log.
export function task_streak(task: Task, logs: TaskLog[], today: string): number {
  const log_map = new Map<string, 'done' | 'skipped'>()
  for (const l of logs) {
    log_map.set(l.date, l.status)
  }

  // Build list of firing dates over the last 60 days (sorted ascending).
  const start_date = addDays(new Date(today + 'T00:00:00Z'), -60)
  const end_date   = new Date(today + 'T23:59:59Z')
  let firing_dates: string[]

  if (task.rruleString === null) {
    // Fires every day — generate the range manually.
    firing_dates = []
    let d = new Date(start_date)
    while (d <= end_date) {
      firing_dates.push(format(d, 'yyyy-MM-dd'))
      d = addDays(d, 1)
    }
  } else {
    try {
      const rule   = RRule.fromString(task.rruleString)
      const ranged = new RRule({ ...rule.origOptions, dtstart: start_date })
      firing_dates = ranged.between(start_date, end_date, true)
        .map(d => d.toISOString().slice(0, 10))
    } catch {
      return 0
    }
  }

  // Walk backwards from most recent firing date.
  let streak = 0
  for (let i = firing_dates.length - 1; i >= 0; i--) {
    const date = firing_dates[i]
    if (date > today) continue
    // If today has no log yet, skip it (don't penalize pending tasks).
    if (date === today && !log_map.has(date)) continue
    if (!log_map.has(date)) break
    streak++
  }

  return streak
}

// Builds UpcomingReminder entries for tasks that have `time !== null`.
// Used to schedule FCM reminder jobs (same mechanism as calendar event reminders).
export function build_task_reminders(
  tasks: Task[],
  today: Date,
  days_ahead: number,
): UpcomingReminder[] {
  const horizon = new Date(today.getTime() + days_ahead * 86_400_000)
  const result: UpcomingReminder[] = []

  for (const task of tasks) {
    if (!task.active || task.time === null) continue

    const start_str = format(today, 'yyyy-MM-dd')
    const end_str   = format(horizon, 'yyyy-MM-dd')
    let dates: string[]

    if (task.rruleString === null) {
      dates = []
      let d = new Date(today)
      while (format(d, 'yyyy-MM-dd') <= end_str) {
        dates.push(format(d, 'yyyy-MM-dd'))
        d = addDays(d, 1)
      }
    } else {
      try {
        const rule   = RRule.fromString(task.rruleString)
        const ranged = new RRule({ ...rule.origOptions, dtstart: new Date(start_str + 'T00:00:00Z') })
        dates = ranged.between(
          new Date(start_str + 'T00:00:00Z'),
          new Date(end_str   + 'T23:59:59Z'),
          true,
        ).map(d => d.toISOString().slice(0, 10))
      } catch {
        continue
      }
    }

    for (const date of dates) {
      const fire_at = new Date(`${date}T${task.time}:00`)
      if (fire_at <= today || fire_at > horizon) continue
      result.push({
        event_id: `task_${task.id}_${date}`,
        title:    task.title,
        body:     'Task reminder',
        fire_at,
      })
    }
  }

  return result
}

// For each active task still undone today, schedules one notification for
// tomorrow at `reminder_time`. The body shows how many days it's been pending.
// `dates_to_check[0]` must be today; the rest are previous days (oldest last).
export function build_task_carry_reminders(
  tasks: Task[],
  done_dates_map: Map<string, Set<string>>,
  dates_to_check: string[],
  reminder_time: string,
  today: Date,
): UpcomingReminder[] {
  const tomorrow_str = format(addDays(today, 1), 'yyyy-MM-dd')
  const fire_at      = new Date(`${tomorrow_str}T${reminder_time}:00`)
  const result: UpcomingReminder[] = []

  for (const task of tasks) {
    if (!task.active) continue
    const done_dates = done_dates_map.get(task.id) ?? new Set<string>()

    const task_due_on = (date_str: string) => {
      if (task.rruleString === null) return true
      try {
        const rule   = RRule.fromString(task.rruleString)
        const start  = new Date(date_str + 'T00:00:00Z')
        const end    = new Date(date_str + 'T23:59:59Z')
        const ranged = new RRule({ ...rule.origOptions, dtstart: start })
        return ranged.between(start, end, true).length > 0
      } catch { return false }
    }

    // Skip entirely if today is already done or task wasn't due today
    const today_str = dates_to_check[0]
    if (done_dates.has(today_str) || !task_due_on(today_str)) continue

    // Count how many recent days were also undone (today + previous)
    let pending_days = 0
    for (const date_str of dates_to_check) {
      if (!task_due_on(date_str) || done_dates.has(date_str)) break
      pending_days++
    }

    result.push({
      event_id: `task_carry_${task.id}_${tomorrow_str}`,
      title:    task.title,
      body:     pending_days <= 1 ? 'Still pending.' : `Pending for ${pending_days} days.`,
      fire_at,
    })
  }

  return result
}

// ── Helpers ───────────────────────────────────────────────────────────────────

// Returns a human-readable description of the repeat schedule.
// Uses string matching rather than rrule option inspection to avoid type issues
// with the rrule library's Weekday/WeekdayStr union.
export function repeat_description(rrule_str: string | null): string {
  if (rrule_str === null) return 'Every day'
  if (rrule_str === 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR') return 'Weekdays'
  if (rrule_str.startsWith('FREQ=DAILY')) return 'Every day'
  if (rrule_str.startsWith('FREQ=WEEKLY;BYDAY=')) {
    const byday = rrule_str.split('BYDAY=')[1]?.split(';')[0] ?? ''
    const name_map: Record<string, string> = {
      MO: 'Mon', TU: 'Tue', WE: 'Wed', TH: 'Thu', FR: 'Fri', SA: 'Sat', SU: 'Sun',
    }
    return byday.split(',').map(d => name_map[d] ?? d).join(', ')
  }
  if (rrule_str.startsWith('FREQ=MONTHLY;BYMONTHDAY=')) {
    const dom = rrule_str.split('BYMONTHDAY=')[1]?.split(';')[0] ?? ''
    return `Monthly on ${dom}`
  }
  return 'Custom'
}

export function new_task_log(task_id: string, date: string, status: 'done' | 'skipped'): TaskLog {
  return newRecord<TaskLog>({ taskId: task_id, date, status, note: '' })
}
