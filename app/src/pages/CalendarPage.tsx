import { useState, useEffect, useCallback } from 'react'
import {
  format, startOfMonth, endOfMonth, eachDayOfInterval,
  startOfWeek, endOfWeek, isSameMonth, isToday, addMonths, subMonths,
} from 'date-fns'
import { NotificationPrompt } from '../components/NotificationPrompt'
import { EventForm } from '../components/EventForm'
import { schedule_reminder_jobs } from '../lib/notifications'
import {
  list_events_for_month, list_events_for_date,
  get_day_note, save_day_note_text, delete_event_local,
  EVENT_COLORS, event_subtitle, countdown_label, build_upcoming_reminders,
} from '../lib/calendar'
import {
  list_tasks, save_task_log, tasks_due_on, new_task_log,
} from '../lib/tasks'
import { db, live } from '../lib/db'
import { useAuth } from '../contexts/AuthContext'
import {
  list_accounts, list_loans, list_fds, list_rds, list_card_emis, list_bills,
} from '../lib/money'
import { compute_financial_dates } from '../lib/forecast'
import { useSyncRefresh } from '../hooks/useSyncRefresh'
import type { CalendarEvent, FinancialDate, Task, TaskLog } from '../lib/types'

const FIN_DATE_LABELS: Record<string, string> = {
  loan_emi:        'EMI due',
  rd_debit:        'RD debit',
  card_statement:  'Statement close',
  card_due:        'Card due',
  card_emi:        'Card EMI',
  fd_maturity:     'FD matures',
  rd_maturity:     'RD matures',
  bill_due:        'Bill due',
}

const PRIORITY_DOT: Record<string, string> = {
  high:   'bg-green-500',
  medium: 'bg-amber-400',
  low:    'bg-gray-300',
}

export function CalendarPage() {
  const { uid, data_key } = useAuth()
  const refresh_key = useSyncRefresh()

  const [current,       set_current]       = useState(new Date())
  const [month_events,  set_month_events]  = useState<CalendarEvent[]>([])
  const [selected_date, set_selected_date] = useState(format(new Date(), 'yyyy-MM-dd'))
  const [day_events,    set_day_events]    = useState<CalendarEvent[]>([])
  const [day_note,      set_day_note]      = useState('')
  const [note_saving,   set_note_saving]   = useState(false)
  const [show_form,     set_show_form]     = useState(false)
  const [editing_event, set_editing_event] = useState<CalendarEvent | null>(null)
  const [deleting_id,   set_deleting_id]   = useState<string | null>(null)
  const [fin_dates_map, set_fin_dates_map] = useState<Record<string, FinancialDate[]>>({})
  const [tasks,          set_tasks]          = useState<Task[]>([])
  const [task_dates_map, set_task_dates_map] = useState<Record<string, Task[]>>({})
  const [selected_logs,  set_selected_logs]  = useState<Record<string, TaskLog>>({})
  const [log_saving,     set_log_saving]     = useState<string | null>(null)

  const year  = current.getFullYear()
  const month = current.getMonth() + 1

  const load_month = useCallback(async () => {
    const events = await list_events_for_month(year, month)
    set_month_events(events)

    // Load financial dates for this month
    try {
      const range_start = format(startOfMonth(current), 'yyyy-MM-dd')
      const range_end   = format(endOfMonth(current), 'yyyy-MM-dd')
      const [acc, loans, fds, rds, emis, bills] = await Promise.all([
        list_accounts(), list_loans(), list_fds(), list_rds(), list_card_emis(), list_bills(),
      ])
      const fin = compute_financial_dates(range_start, range_end, acc, loans, fds, rds, emis, bills)
      const fmap: Record<string, FinancialDate[]> = {}
      for (const fd of fin) {
        fmap[fd.date] = [...(fmap[fd.date] ?? []), fd]
      }
      set_fin_dates_map(fmap)
    } catch {
      // Financial dates are non-critical; silently ignore errors
    }

    // Load tasks and compute which days have non-daily tasks due (calendar dots)
    try {
      const loaded_tasks = await list_tasks()
      set_tasks(loaded_tasks)
      const non_daily = loaded_tasks.filter(t => t.active && t.rruleString !== null)
      const tmap: Record<string, Task[]> = {}
      const days_in_month = eachDayOfInterval({
        start: startOfMonth(current),
        end:   endOfMonth(current),
      })
      for (const day of days_in_month) {
        const day_str = format(day, 'yyyy-MM-dd')
        const due = tasks_due_on(non_daily, day_str)
        if (due.length > 0) tmap[day_str] = due
      }
      set_task_dates_map(tmap)
    } catch {
      // Task dates are non-critical
    }
  }, [year, month, refresh_key])

  useEffect(() => { void load_month() }, [load_month])

  useEffect(() => {
    void list_events_for_date(selected_date).then(set_day_events)
    void get_day_note(selected_date).then(n => set_day_note(n?.text ?? ''))
    // Load task logs for the selected date
    void db.taskLogs
      .where('taskId').anyOf(tasks.map(t => t.id))
      .filter(r => r.date === selected_date && r.deletedAt === null)
      .toArray()
      .then(logs => {
        const lmap: Record<string, TaskLog> = {}
        for (const l of logs) lmap[l.taskId] = l
        set_selected_logs(lmap)
      })
  }, [selected_date, month_events, tasks])

  const month_start = startOfMonth(current)
  const month_end   = endOfMonth(current)
  const grid_start  = startOfWeek(month_start, { weekStartsOn: 1 })
  const grid_end    = endOfWeek(month_end,   { weekStartsOn: 1 })
  const days        = eachDayOfInterval({ start: grid_start, end: grid_end })

  const events_map: Record<string, CalendarEvent[]> = {}
  for (const ev of month_events) {
    if (!events_map[ev.date]) events_map[ev.date] = []
    events_map[ev.date].push(ev)
  }

  async function handle_event_saved(_event: CalendarEvent) {
    set_show_form(false)
    set_editing_event(null)
    await load_month()
    if (uid && data_key) {
      const all_events = await live(db.events).toArray()
      const reminders = build_upcoming_reminders(all_events, new Date(), 14)
      void schedule_reminder_jobs(uid, data_key, reminders)
    }
  }

  async function handle_delete(id: string) {
    set_deleting_id(null)
    await delete_event_local(id)
    await load_month()
  }

  async function handle_note_blur() {
    if (!day_note.trim() && !(await get_day_note(selected_date))) return
    set_note_saving(true)
    try { await save_day_note_text(selected_date, day_note) }
    finally { set_note_saving(false) }
  }

  async function handle_task_log(task: Task, status: 'done' | 'skipped') {
    set_log_saving(task.id)
    try {
      await save_task_log(new_task_log(task.id, selected_date, status))
      // Reload logs for selected date
      const logs = await db.taskLogs
        .where('taskId').anyOf(tasks.map(t => t.id))
        .filter(r => r.date === selected_date && r.deletedAt === null)
        .toArray()
      const lmap: Record<string, TaskLog> = {}
      for (const l of logs) lmap[l.taskId] = l
      set_selected_logs(lmap)
    } finally {
      set_log_saving(null)
    }
  }

  const today_str = format(new Date(), 'yyyy-MM-dd')

  return (
    <div className="flex flex-col h-full bg-gray-50">
      <NotificationPrompt />

      {/* Month header */}
      <div className="flex items-center justify-between px-4 py-3 bg-white border-b border-gray-100">
        <button
          onClick={() => set_current(subMonths(current, 1))}
          className="p-2 rounded-full hover:bg-gray-100 active:bg-gray-200"
          aria-label="Previous month"
        >
          <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path d="M15 18l-6-6 6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>
        <h1 className="text-base font-semibold text-gray-900">
          {format(current, 'MMMM yyyy')}
        </h1>
        <button
          onClick={() => set_current(addMonths(current, 1))}
          className="p-2 rounded-full hover:bg-gray-100 active:bg-gray-200"
          aria-label="Next month"
        >
          <svg className="w-5 h-5 text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path d="M9 18l6-6-6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>
      </div>

      {/* Day-of-week headers */}
      <div className="grid grid-cols-7 px-2 bg-white">
        {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => (
          <div key={d} className="text-center text-xs font-medium text-gray-400 py-1">{d}</div>
        ))}
      </div>

      {/* Month grid */}
      <div className="grid grid-cols-7 px-2 bg-white pb-2">
        {days.map(day => {
          const day_str    = format(day, 'yyyy-MM-dd')
          const outside    = !isSameMonth(day, current)
          const is_today   = isToday(day)
          const is_selected = day_str === selected_date
          const dot_events  = events_map[day_str] ?? []
          const has_fin     = (fin_dates_map[day_str]?.length ?? 0) > 0
          const has_tasks   = (task_dates_map[day_str]?.length ?? 0) > 0

          return (
            <button
              key={day_str}
              onClick={() => set_selected_date(day_str)}
              className={`flex flex-col items-center pt-1.5 pb-1 rounded-xl mx-0.5 my-0.5 transition-colors
                ${outside ? 'opacity-25' : ''}
                ${is_selected && !is_today ? 'bg-indigo-50' : ''}
                ${!is_selected && !is_today ? 'hover:bg-gray-50 active:bg-gray-100' : ''}
              `}
            >
              <span className={`text-sm w-7 h-7 flex items-center justify-center rounded-full
                ${is_today ? 'bg-indigo-600 text-white font-semibold' : 'text-gray-800'}
              `}>
                {format(day, 'd')}
              </span>
              {/* Up to 3 event dots + amber dot for financial dates */}
              <div className="flex gap-0.5 mt-0.5 h-2 items-center">
                {dot_events.slice(0, 3).map((ev, i) => (
                  <span
                    key={i}
                    className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                    style={{ backgroundColor: EVENT_COLORS[ev.type] }}
                  />
                ))}
                {has_fin && (
                  <span className="w-1.5 h-1.5 rounded-full flex-shrink-0 bg-amber-400" />
                )}
                {has_tasks && (
                  <span className="w-1.5 h-1.5 rounded-full flex-shrink-0 bg-teal-400" />
                )}
              </div>
            </button>
          )
        })}
      </div>

      {/* Day detail panel */}
      <div className="flex-1 overflow-y-auto">
        <div className="px-4 pt-3 pb-24">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-gray-700">
              {selected_date === today_str
                ? 'Today'
                : format(new Date(selected_date + 'T00:00:00'), 'EEE, d MMM yyyy')}
            </h2>
            <button
              onClick={() => { set_editing_event(null); set_show_form(true) }}
              className="flex items-center gap-1 text-xs font-medium text-indigo-600 bg-indigo-50 px-3 py-1.5 rounded-full"
            >
              <span className="text-base leading-none">+</span> Add event
            </button>
          </div>

          {/* Events */}
          {day_events.length > 0 ? (
            <div className="space-y-2 mb-4">
              {day_events.map(ev => {
                const yr  = parseInt(selected_date.slice(0, 4))
                const sub = event_subtitle(ev, yr)
                const countdown = countdown_label(ev.date, today_str)
                return (
                  <div key={ev.id} className="bg-white rounded-xl p-3 shadow-sm border border-gray-100">
                    <div className="flex items-start justify-between">
                      <div className="flex items-start gap-2 flex-1 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full flex-shrink-0 mt-1"
                          style={{ backgroundColor: EVENT_COLORS[ev.type] }}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-gray-900">{ev.title}</p>
                          {sub && <p className="text-xs text-gray-500 mt-0.5">{sub}</p>}
                          {countdown && countdown !== 'Today' && (
                            <p className="text-xs text-indigo-500 mt-0.5">{countdown}</p>
                          )}
                          {ev.giftNotes && (
                            <p className="text-xs text-amber-600 mt-1 italic">{ev.giftNotes}</p>
                          )}
                          {ev.notes && <p className="text-xs text-gray-500 mt-1">{ev.notes}</p>}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 ml-2 flex-shrink-0">
                        <button
                          onClick={() => { set_editing_event(ev); set_show_form(true) }}
                          className="text-xs text-gray-400 hover:text-gray-600 p-1"
                        >
                          Edit
                        </button>
                        {deleting_id === ev.id ? (
                          <span className="flex items-center gap-1.5">
                            <span className="text-xs text-gray-500">Delete?</span>
                            <button onClick={() => handle_delete(ev.id)} className="text-xs text-red-600 font-medium">Yes</button>
                            <button onClick={() => set_deleting_id(null)} className="text-xs text-gray-400">No</button>
                          </span>
                        ) : (
                          <button
                            onClick={() => set_deleting_id(ev.id)}
                            className="text-xs text-red-400 hover:text-red-600 p-1"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <p className="text-sm text-gray-400 mb-4">No events on this day.</p>
          )}

          {(fin_dates_map[selected_date]?.length ?? 0) > 0 && (
            <div className="mb-4">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Financial</p>
              <div className="space-y-1.5">
                {(fin_dates_map[selected_date] ?? []).map((fd, i) => (
                  <div key={i} className="flex items-center justify-between bg-amber-50 border border-amber-100 rounded-xl px-3 py-2.5">
                    <p className="text-sm text-gray-700">{fd.label || FIN_DATE_LABELS[fd.kind] || fd.kind}</p>
                    {fd.amount && fd.amount !== '0' && (
                      <p className="text-sm font-semibold text-amber-700">
                        ₹{parseFloat(fd.amount).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Tasks due on selected date */}
          {tasks_due_on(tasks, selected_date).length > 0 && (
            <div className="mb-4">
              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Tasks</p>
              <div className="space-y-1.5">
                {tasks_due_on(tasks, selected_date).map(task => {
                  const log     = selected_logs[task.id]
                  const is_done = log?.status === 'done'
                  const is_skip = log?.status === 'skipped'
                  return (
                    <div
                      key={task.id}
                      className={`flex items-center gap-3 rounded-xl px-3 py-2.5 border
                        ${is_done ? 'bg-green-50 border-green-200' : is_skip ? 'bg-gray-50 border-gray-200' : 'bg-white border-gray-100'}`}
                    >
                      <span className={`w-2 h-2 rounded-full flex-shrink-0 ${PRIORITY_DOT[task.priority]}`} />
                      <p className={`text-sm flex-1 ${is_done ? 'line-through text-gray-400' : 'text-gray-700'}`}>
                        {task.title}
                      </p>
                      {log ? (
                        <span className={`text-xs font-semibold px-2 py-0.5 rounded-lg flex-shrink-0
                          ${is_done ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                          {is_done ? 'Done ✓' : 'Skipped'}
                        </span>
                      ) : (
                        <div className="flex gap-1 flex-shrink-0">
                          <button
                            onClick={() => handle_task_log(task, 'done')}
                            disabled={log_saving === task.id}
                            className="text-xs font-semibold text-white bg-indigo-600 px-2 py-1 rounded-lg disabled:opacity-50"
                          >
                            Done
                          </button>
                          <button
                            onClick={() => handle_task_log(task, 'skipped')}
                            disabled={log_saving === task.id}
                            className="text-xs font-semibold text-gray-600 bg-gray-100 px-2 py-1 rounded-lg disabled:opacity-50"
                          >
                            Skip
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          )}

          {/* Day note */}
          <div className="mb-4">
            <textarea
              value={day_note}
              onChange={e => set_day_note(e.target.value)}
              onBlur={handle_note_blur}
              placeholder="Notes for this day…"
              rows={3}
              className="w-full text-sm bg-white border border-gray-200 rounded-xl px-3 py-2.5 resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {note_saving && <p className="text-xs text-gray-400 mt-1">Saving…</p>}
          </div>
        </div>
      </div>

      {/* Event form — full-screen modal */}
      {show_form && (
        <EventForm
          initial={editing_event}
          initial_date={selected_date}
          onSave={handle_event_saved}
          onClose={() => { set_show_form(false); set_editing_event(null) }}
        />
      )}
    </div>
  )
}
