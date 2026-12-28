import { useState, useEffect, useCallback, useRef } from 'react'
import {
  format, startOfMonth, endOfMonth, eachDayOfInterval,
  startOfWeek, endOfWeek, isSameMonth, isToday, addMonths, subMonths,
  addDays, subDays, addWeeks, subWeeks,
} from 'date-fns'
import { NotificationPrompt } from '../components/NotificationPrompt'
import { EventForm } from '../components/EventForm'
import { schedule_reminder_jobs } from '../lib/notifications'
import {
  list_events_for_month, list_events_for_date,
  get_day_note, save_day_note_text, delete_event_local, save_event_local,
  EVENT_COLORS, event_subtitle, countdown_label, build_upcoming_reminders,
  build_financial_reminders, next_yearly_occurrence,
} from '../lib/calendar'
import {
  list_tasks, save_task_log, tasks_due_on, new_task_log,
} from '../lib/tasks'
import { db, live, newRecord } from '../lib/db'
import { useAuth } from '../contexts/AuthContext'
import {
  list_accounts, list_loans, list_fds, list_rds, list_card_emis, list_bills,
  list_investments, list_income_sources,
} from '../lib/money'
import { compute_financial_dates } from '../lib/forecast'
import { useSyncRefresh } from '../hooks/useSyncRefresh'
import { fmt_currency } from '../lib/settings'
import { useSettings } from '../hooks/useSettings'
import type { CalendarEvent, FinancialDate, FinancialDateKind, Task, TaskLog } from '../lib/types'
import { parse_ics, type IcsImportEvent } from '../lib/ics_import'

// ── Types ────────────────────────────────────────────────────────────────────

type MainView     = 'calendar' | 'list'
type CalSub       = 'month' | 'week' | 'day'
type ListGroup    = 'month' | 'type' | 'account'

type ListItem =
  | { kind: 'financial'; date: string; fin: FinancialDate }
  | { kind: 'event';     date: string; ev:  CalendarEvent }
  | { kind: 'task';      date: string; task: Task }

// ── Constants ────────────────────────────────────────────────────────────────

const FIN_DATE_LABELS: Record<string, string> = {
  loan_emi:        'EMI due',
  rd_debit:        'RD debit',
  card_statement:  'Statement close',
  card_due:        'Card due',
  card_emi:        'Card EMI',
  fd_maturity:     'FD matures',
  rd_maturity:     'RD matures',
  bill_due:        'Bill due',
  sip:             'SIP debit',
  income:          'Income',
}

// Human-readable group name for financial date kinds in "type" grouping
const FIN_KIND_GROUP: Partial<Record<FinancialDateKind, string>> = {
  loan_emi:        'Loan EMIs',
  rd_debit:        'RD Debits',
  card_statement:  'Card Statements',
  card_due:        'Card Payments',
  card_emi:        'Card EMIs',
  fd_maturity:     'FD Maturities',
  rd_maturity:     'RD Maturities',
  bill_due:        'Bills',
  sip:             'SIP Debits',
  income:          'Income',
}

const PRIORITY_DOT: Record<string, string> = {
  high:   'bg-green-500',
  medium: 'bg-amber-400',
  low:    'bg-gray-300 dark:bg-gray-600',
}

// Recurring kinds — only show next occurrence in list view
const RECURRING_KINDS = new Set<FinancialDateKind>([
  'loan_emi', 'rd_debit', 'card_due', 'card_statement', 'card_emi', 'bill_due', 'sip', 'income',
])

// Per-kind color tokens — hex for inline dots, Tailwind strings for cards/borders.
// All class strings must be complete so Tailwind's purge keeps them.
interface KindColors { hex: string; bg: string; border: string; text: string; border_l: string; dot: string }
const FIN_KIND_COLORS: Partial<Record<string, KindColors>> = {
  // Payments due — red family (action required)
  card_due:            { hex: '#ef4444', bg: 'bg-red-50',     border: 'border-red-100',     text: 'text-red-700',    border_l: 'border-l-red-400',    dot: 'bg-red-400' },
  loan_emi:            { hex: '#f43f5e', bg: 'bg-rose-50',    border: 'border-rose-100',    text: 'text-rose-700',   border_l: 'border-l-rose-400',   dot: 'bg-rose-400' },
  card_emi:            { hex: '#f43f5e', bg: 'bg-rose-50',    border: 'border-rose-100',    text: 'text-rose-700',   border_l: 'border-l-rose-400',   dot: 'bg-rose-400' },
  bill_due:            { hex: '#ec4899', bg: 'bg-pink-50',    border: 'border-pink-100',    text: 'text-pink-700',   border_l: 'border-l-pink-400',   dot: 'bg-pink-400' },
  // Savings debits — orange/amber
  rd_debit:            { hex: '#f97316', bg: 'bg-orange-50',  border: 'border-orange-100',  text: 'text-orange-700', border_l: 'border-l-orange-400', dot: 'bg-orange-400' },
  card_statement:      { hex: '#f59e0b', bg: 'bg-amber-50',   border: 'border-amber-100',   text: 'text-amber-700',  border_l: 'border-l-amber-400',  dot: 'bg-amber-400' },
  yearly_expense:      { hex: '#f97316', bg: 'bg-orange-50',  border: 'border-orange-100',  text: 'text-orange-700', border_l: 'border-l-orange-400', dot: 'bg-orange-400' },
  // Investments — indigo/purple
  sip:                 { hex: '#6366f1', bg: 'bg-indigo-50',  border: 'border-indigo-100',  text: 'text-indigo-700', border_l: 'border-l-indigo-400', dot: 'bg-indigo-400' },
  subscription_renewal:{ hex: '#a855f7', bg: 'bg-purple-50',  border: 'border-purple-100',  text: 'text-purple-700', border_l: 'border-l-purple-400', dot: 'bg-purple-400' },
  insurance_premium:   { hex: '#06b6d4', bg: 'bg-cyan-50',    border: 'border-cyan-100',    text: 'text-cyan-700',   border_l: 'border-l-cyan-400',   dot: 'bg-cyan-400' },
  // Maturities / inflows — green family
  fd_maturity:         { hex: '#22c55e', bg: 'bg-green-50',   border: 'border-green-100',   text: 'text-green-700',  border_l: 'border-l-green-400',  dot: 'bg-green-400' },
  rd_maturity:         { hex: '#10b981', bg: 'bg-emerald-50', border: 'border-emerald-100', text: 'text-emerald-700',border_l: 'border-l-emerald-400',dot: 'bg-emerald-400' },
  income:              { hex: '#22c55e', bg: 'bg-green-50',   border: 'border-green-100',   text: 'text-green-700',  border_l: 'border-l-green-400',  dot: 'bg-green-400' },
}
const FIN_COLOR_FALLBACK: KindColors = {
  hex: '#f59e0b', bg: 'bg-amber-50', border: 'border-amber-100', text: 'text-amber-700', border_l: 'border-l-amber-400', dot: 'bg-amber-400',
}
function fin_color(kind: string): KindColors {
  return FIN_KIND_COLORS[kind] ?? FIN_COLOR_FALLBACK
}

// ── Component ────────────────────────────────────────────────────────────────

export function CalendarPage() {
  const { uid, data_key } = useAuth()
  const refresh_key = useSyncRefresh()
  const settings = useSettings()

  // ── View state
  const [main_view,     set_main_view]     = useState<MainView>('calendar')
  const [cal_sub,       set_cal_sub]       = useState<CalSub>('month')
  const [list_group,    set_list_group]    = useState<ListGroup>('month')

  // ── Calendar state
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
  const [tasks,         set_tasks]         = useState<Task[]>([])
  const [task_dates_map, set_task_dates_map] = useState<Record<string, Task[]>>({})
  const [month_logs_map, set_month_logs_map] = useState<Record<string, 'done' | 'skipped'>>({}) // taskId:date → status
  const [selected_logs,  set_selected_logs]  = useState<Record<string, TaskLog>>({})
  const [log_saving,     set_log_saving]     = useState<string | null>(null)

  // ── List view state
  const [list_items,    set_list_items]    = useState<ListItem[]>([])
  const [list_loading,  set_list_loading]  = useState(false)
  const [list_error,    set_list_error]    = useState<string | null>(null)
  // accounts map for account-name resolution in list grouping
  const [acc_name_map,  set_acc_name_map]  = useState<Record<string, string>>({})

  // ── ICS import state
  const [import_events,       set_import_events]       = useState<IcsImportEvent[]>([])
  const [show_import_modal,   set_show_import_modal]   = useState(false)
  const [import_selected,     set_import_selected]     = useState<Set<string>>(new Set())
  const [import_loading,      set_import_loading]      = useState(false)
  const ics_input_ref = useRef<HTMLInputElement>(null)

  const today_str = format(new Date(), 'yyyy-MM-dd')
  const year  = current.getFullYear()
  const month = current.getMonth() + 1

  // ── Load calendar month data ───────────────────────────────────────────────

  const load_month = useCallback(async () => {
    // Range: for week view extend to cover the full week even if it crosses month boundary
    let range_start: string
    let range_end: string
    if (cal_sub === 'week') {
      const week_start = startOfWeek(current, { weekStartsOn: 1 })
      const week_end   = endOfWeek(current, { weekStartsOn: 1 })
      range_start = format(week_start, 'yyyy-MM-dd')
      range_end   = format(week_end,   'yyyy-MM-dd')
    } else {
      range_start = format(startOfMonth(current), 'yyyy-MM-dd')
      range_end   = format(endOfMonth(current),   'yyyy-MM-dd')
    }

    const events = await list_events_for_month(year, month)
    set_month_events(events)

    try {
      const [acc, loans, fds, rds, emis, bills, investments, income_sources] = await Promise.all([
        list_accounts(), list_loans(), list_fds(), list_rds(), list_card_emis(), list_bills(),
        list_investments(), list_income_sources(),
      ])
      const fin = compute_financial_dates(range_start, range_end, acc, loans, fds, rds, emis, bills, investments, income_sources)
      const fmap: Record<string, FinancialDate[]> = {}
      for (const fd of fin) {
        fmap[fd.date] = [...(fmap[fd.date] ?? []), fd]
      }
      set_fin_dates_map(fmap)
    } catch {
      // non-critical
    }

    try {
      const loaded_tasks = await list_tasks()
      set_tasks(loaded_tasks)
      const non_daily = loaded_tasks.filter(t => t.active && t.rruleString !== null)
      const tmap: Record<string, Task[]> = {}
      const days_in_range = eachDayOfInterval({
        start: new Date(range_start + 'T00:00:00'),
        end:   new Date(range_end   + 'T00:00:00'),
      })
      for (const day of days_in_range) {
        const day_str = format(day, 'yyyy-MM-dd')
        const due = tasks_due_on(non_daily, day_str)
        if (due.length > 0) tmap[day_str] = due
      }
      set_task_dates_map(tmap)

      // Load task logs for the month range so grid dots can go hollow when done
      const all_logs = await db.taskLogs
        .filter(l => l.deletedAt === null && l.date >= range_start && l.date <= range_end)
        .toArray()
      const lmap: Record<string, 'done' | 'skipped'> = {}
      for (const log of all_logs) {
        lmap[`${log.taskId}:${log.date}`] = log.status
      }
      set_month_logs_map(lmap)
    } catch {
      // non-critical
    }
  }, [year, month, cal_sub, current, refresh_key])

  useEffect(() => { void load_month() }, [load_month])

  // ── Schedule financial reminders on mount ──────────────────────────────────

  useEffect(() => {
    if (!uid || !data_key) return
    void (async () => {
      try {
        const today = new Date()
        const range_end = addDays(today, 14).toISOString().slice(0, 10)
        const range_start_str = today_str
        const [acc, loans, fds, rds, emis, bills, investments, income_sources] = await Promise.all([
          list_accounts(), list_loans(), list_fds(), list_rds(), list_card_emis(), list_bills(),
          list_investments(), list_income_sources(),
        ])
        const fin = compute_financial_dates(range_start_str, range_end, acc, loans, fds, rds, emis, bills, investments, income_sources)
        const event_reminders = build_upcoming_reminders(await live(db.events).toArray(), today, 14)
        const fin_reminders   = build_financial_reminders(fin, today, 14, settings.currencySymbol)
        void schedule_reminder_jobs(uid, data_key, [...event_reminders, ...fin_reminders])
      } catch {
        // non-critical
      }
    })()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, data_key])

  // ── Load list view data ────────────────────────────────────────────────────

  const load_list_items = useCallback(async () => {
    set_list_loading(true)
    set_list_error(null)
    try {
      const range_end = addMonths(new Date(), 12).toISOString().slice(0, 10)
      const [acc, loans, fds, rds, emis, bills, all_events, all_tasks, investments, income_sources] = await Promise.all([
        list_accounts(), list_loans(), list_fds(), list_rds(), list_card_emis(), list_bills(),
        live(db.events).toArray(), list_tasks(),
        list_investments(), list_income_sources(),
      ])

      // Build account name lookup
      const name_map: Record<string, string> = {}
      for (const a of acc) name_map[a.id] = a.name
      set_acc_name_map(name_map)

      // Financial dates: deduplicate recurring to next occurrence only
      const fin_all = compute_financial_dates(today_str, range_end, acc, loans, fds, rds, emis, bills, investments, income_sources)
      const seen_recurring = new Set<string>()
      const fin_items: ListItem[] = []
      for (const f of fin_all) {
        if (RECURRING_KINDS.has(f.kind)) {
          const key = `${f.kind}_${f.sourceId}`
          if (seen_recurring.has(key)) continue
          seen_recurring.add(key)
        }
        fin_items.push({ kind: 'financial', date: f.date, fin: f })
      }

      // Calendar events: yearly → next occurrence; one-time → their date if future
      const ev_items: ListItem[] = []
      for (const ev of all_events) {
        if (ev.deletedAt) continue
        const date = ev.repeat === 'yearly'
          ? next_yearly_occurrence(ev.date, today_str)
          : ev.date
        if (date >= today_str && date <= range_end) {
          ev_items.push({ kind: 'event', date, ev: { ...ev, date } })
        }
      }

      // Tasks: find next due date per active task (search next 60 days)
      const task_items: ListItem[] = []
      const active_tasks = all_tasks.filter(t => t.active && t.rruleString !== null)
      const search_end = addDays(new Date(), 60).toISOString().slice(0, 10)
      const task_seen = new Set<string>()
      let search_day = new Date(today_str + 'T00:00:00')
      while (format(search_day, 'yyyy-MM-dd') <= search_end) {
        const day_str = format(search_day, 'yyyy-MM-dd')
        const due = tasks_due_on(active_tasks, day_str)
        for (const task of due) {
          if (!task_seen.has(task.id)) {
            task_seen.add(task.id)
            task_items.push({ kind: 'task', date: day_str, task })
          }
        }
        search_day = addDays(search_day, 1)
      }

      const all_items = [...fin_items, ...ev_items, ...task_items]
        .sort((a, b) => a.date.localeCompare(b.date))
      set_list_items(all_items)
    } catch (e) {
      set_list_error(e instanceof Error ? e.message : 'Failed to load.')
    } finally {
      set_list_loading(false)
    }
  }, [today_str, refresh_key])

  useEffect(() => {
    if (main_view === 'list') void load_list_items()
  }, [main_view, load_list_items])

  // ── Day detail data ────────────────────────────────────────────────────────

  useEffect(() => {
    void list_events_for_date(selected_date).then(set_day_events)
    void get_day_note(selected_date).then(n => set_day_note(n?.text ?? ''))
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

  // ── Grid helpers ──────────────────────────────────────────────────────────

  const month_start = startOfMonth(current)
  const month_end   = endOfMonth(current)
  const grid_start  = startOfWeek(month_start, { weekStartsOn: 1 })
  const grid_end    = endOfWeek(month_end,     { weekStartsOn: 1 })
  const month_days  = eachDayOfInterval({ start: grid_start, end: grid_end })

  const week_start  = startOfWeek(current, { weekStartsOn: 1 })
  const week_days   = eachDayOfInterval({ start: week_start, end: endOfWeek(current, { weekStartsOn: 1 }) })

  const events_map: Record<string, CalendarEvent[]> = {}
  for (const ev of month_events) {
    if (!events_map[ev.date]) events_map[ev.date] = []
    events_map[ev.date].push(ev)
  }

  // ── Handlers ──────────────────────────────────────────────────────────────

  async function handle_event_saved(_event: CalendarEvent) {
    set_show_form(false)
    set_editing_event(null)
    await load_month()
    if (uid && data_key) {
      const all_events = await live(db.events).toArray()
      const event_reminders = build_upcoming_reminders(all_events, new Date(), 14)
      void schedule_reminder_jobs(uid, data_key, event_reminders)
    }
  }

  async function handle_delete(id: string) {
    set_deleting_id(null)
    await delete_event_local(id)
    await load_month()
  }

  // ── ICS import ────────────────────────────────────────────────────────────

  function handle_ics_change() {
    const file = ics_input_ref.current?.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const events = parse_ics(reader.result as string)
      set_import_events(events)
      set_import_selected(new Set(events.map(ev => ev.uid)))
      set_show_import_modal(true)
    }
    reader.readAsText(file)
    if (ics_input_ref.current) ics_input_ref.current.value = ''
  }

  async function handle_import_confirm() {
    set_import_loading(true)
    try {
      for (const ev of import_events) {
        if (!import_selected.has(ev.uid)) continue
        const record = newRecord<CalendarEvent>({
          title: ev.title,
          date: ev.date,
          type: ev.type,
          category: null,
          repeat: 'yearly',
          startYear: ev.start_year,
          reminderOffsets: [],
          giftNotes: '',
          notes: ev.notes,
          rruleString: null,
        })
        await save_event_local(record)
      }
      set_show_import_modal(false)
      set_import_events([])
      set_import_selected(new Set())
      void load_month()
    } finally {
      set_import_loading(false)
    }
  }

  function toggle_import_item(uid: string) {
    set_import_selected(prev => {
      const next = new Set(prev)
      if (next.has(uid)) next.delete(uid); else next.add(uid)
      return next
    })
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

  // Navigate prev/next based on current view
  function nav_prev() {
    if (cal_sub === 'month') set_current(subMonths(current, 1))
    else if (cal_sub === 'week') set_current(subWeeks(current, 1))
    else set_selected_date(format(subDays(new Date(selected_date + 'T00:00:00'), 1), 'yyyy-MM-dd'))
  }
  function nav_next() {
    if (cal_sub === 'month') set_current(addMonths(current, 1))
    else if (cal_sub === 'week') set_current(addWeeks(current, 1))
    else set_selected_date(format(addDays(new Date(selected_date + 'T00:00:00'), 1), 'yyyy-MM-dd'))
  }

  function nav_label(): string {
    if (cal_sub === 'month') return format(current, 'MMMM yyyy')
    if (cal_sub === 'week') {
      const ws = startOfWeek(current, { weekStartsOn: 1 })
      const we = endOfWeek(current,   { weekStartsOn: 1 })
      return `${format(ws, 'd MMM')} – ${format(we, 'd MMM yyyy')}`
    }
    return format(new Date(selected_date + 'T00:00:00'), 'EEE, d MMM yyyy')
  }

  // ── Day detail panel (shared between month/week/day views) ─────────────────

  function render_day_detail() {
    return (
      <div className="px-4 pt-3 pb-24">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-200">
            {selected_date === today_str
              ? 'Today'
              : format(new Date(selected_date + 'T00:00:00'), 'EEE, d MMM yyyy')}
          </h2>
          <button
            onClick={() => { set_editing_event(null); set_show_form(true) }}
            className="flex items-center gap-1 text-xs font-medium text-indigo-600 bg-indigo-50 dark:bg-indigo-900/30 px-3 py-1.5 rounded-full"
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
                <div key={ev.id} className="bg-white dark:bg-gray-800 rounded-xl p-3 shadow-sm border border-gray-100 dark:border-gray-700">
                  <div className="flex items-start justify-between">
                    <div className="flex items-start gap-2 flex-1 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full flex-shrink-0 mt-1"
                        style={{ backgroundColor: EVENT_COLORS[ev.type] }}
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-gray-900 dark:text-white">{ev.title}</p>
                        {sub && <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{sub}</p>}
                        {countdown && countdown !== 'Today' && (
                          <p className="text-xs text-indigo-500 mt-0.5">{countdown}</p>
                        )}
                        {ev.giftNotes && (
                          <p className="text-xs text-amber-600 mt-1 italic">{ev.giftNotes}</p>
                        )}
                        {ev.notes && <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{ev.notes}</p>}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 ml-2 flex-shrink-0">
                      <button
                        onClick={() => { set_editing_event(ev); set_show_form(true) }}
                        className="text-xs text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300 p-1"
                      >
                        Edit
                      </button>
                      {deleting_id === ev.id ? (
                        <span className="flex items-center gap-1.5">
                          <span className="text-xs text-gray-500 dark:text-gray-400">Delete?</span>
                          <button onClick={() => handle_delete(ev.id)} className="text-xs text-red-600 font-medium">Yes</button>
                          <button onClick={() => set_deleting_id(null)} className="text-xs text-gray-400 dark:text-gray-500">No</button>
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
          <p className="text-sm text-gray-400 dark:text-gray-500 mb-4">No events on this day.</p>
        )}

        {/* Financial dates */}
        {(fin_dates_map[selected_date]?.length ?? 0) > 0 && (
          <div className="mb-4">
            <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-2">Financial</p>
            <div className="space-y-1.5">
              {(fin_dates_map[selected_date] ?? []).map((fd, i) => {
                const c          = fin_color(fd.kind)
                const is_inflow  = fd.kind === 'income' || fd.kind === 'fd_maturity' || fd.kind === 'rd_maturity'
                return (
                  <div key={i} className={`flex items-center justify-between rounded-xl px-3 py-2.5 border ${c.bg} ${c.border}`}>
                    <p className="text-sm text-gray-700 dark:text-gray-200">{fd.label || FIN_DATE_LABELS[fd.kind] || fd.kind}</p>
                    {fd.amount && fd.amount !== '0' && (
                      <p className={`text-sm font-semibold ${c.text}`}>
                        {is_inflow ? '+' : ''}{fmt_currency(parseFloat(fd.amount), settings.currencySymbol)}
                      </p>
                    )}
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* Tasks */}
        {tasks_due_on(tasks, selected_date).length > 0 && (
          <div className="mb-4">
            <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-2">Tasks</p>
            <div className="space-y-1.5">
              {tasks_due_on(tasks, selected_date).map(task => {
                const log     = selected_logs[task.id]
                const is_done = log?.status === 'done'
                const is_skip = log?.status === 'skipped'
                return (
                  <div
                    key={task.id}
                    className={`flex items-center gap-3 rounded-xl px-3 py-2.5 border
                      ${is_done ? 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800' : is_skip ? 'bg-gray-50 dark:bg-gray-700 border-gray-200 dark:border-gray-600' : 'bg-white dark:bg-gray-800 border-gray-100 dark:border-gray-700'}`}
                  >
                    <span className={`w-2 h-2 rounded-full flex-shrink-0 ${PRIORITY_DOT[task.priority]}`} />
                    <p className={`text-sm flex-1 ${is_done ? 'line-through text-gray-400 dark:text-gray-500' : 'text-gray-700 dark:text-gray-200'}`}>
                      {task.title}
                    </p>
                    {log ? (
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-lg flex-shrink-0
                        ${is_done ? 'bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300' : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400'}`}>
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
                          className="text-xs font-semibold text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 px-2 py-1 rounded-lg disabled:opacity-50"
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
            className="w-full text-sm bg-white dark:bg-gray-800 dark:text-white dark:border-gray-600 dark:placeholder-gray-500 border border-gray-200 rounded-xl px-3 py-2.5 resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
          {note_saving && <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">Saving…</p>}
        </div>
      </div>
    )
  }

  // ── Day cell renderer (shared for month + week grids) ──────────────────────

  function render_day_cell(day: Date, is_outside = false) {
    const day_str    = format(day, 'yyyy-MM-dd')
    const is_today_d = isToday(day)
    const is_sel     = day_str === selected_date
    const dot_events = events_map[day_str] ?? []
    const has_fin    = (fin_dates_map[day_str]?.length ?? 0) > 0
    const has_tasks  = (task_dates_map[day_str]?.length ?? 0) > 0

    return (
      <button
        key={day_str}
        onClick={() => set_selected_date(day_str)}
        className={`flex flex-col items-center pt-1.5 pb-1 rounded-xl mx-0.5 my-0.5 transition-colors
          ${is_outside ? 'opacity-25' : ''}
          ${is_sel && !is_today_d ? 'bg-indigo-50 dark:bg-indigo-900/40' : ''}
          ${!is_sel && !is_today_d ? 'hover:bg-gray-50 dark:hover:bg-gray-700 active:bg-gray-100 dark:active:bg-gray-600' : ''}
        `}
      >
        <span className={`text-sm w-7 h-7 flex items-center justify-center rounded-full
          ${is_today_d ? 'bg-indigo-600 text-white font-semibold' : 'text-gray-800 dark:text-gray-100'}
        `}>
          {format(day, 'd')}
        </span>
        <div className="flex gap-0.5 mt-0.5 h-2 items-center">
          {dot_events.slice(0, 3).map((ev, i) => (
            <span
              key={i}
              className="w-1.5 h-1.5 rounded-full flex-shrink-0"
              style={{ backgroundColor: EVENT_COLORS[ev.type] }}
            />
          ))}
          {has_fin && (fin_dates_map[day_str] ?? []).slice(0, 3).map((fd, i) => {
            const hex    = fin_color(fd.kind).hex
            const is_done = fd.status === 'paid' || fd.status === 'confirmed'
            return (
              <span
                key={i}
                className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                style={is_done
                  ? { border: `1.5px solid ${hex}`, backgroundColor: 'transparent' }
                  : { backgroundColor: hex }
                }
              />
            )
          })}
          {has_tasks && (() => {
            const day_tasks = task_dates_map[day_str] ?? []
            const all_done  = day_tasks.length > 0 && day_tasks.every(t => month_logs_map[`${t.id}:${day_str}`] === 'done')
            return (
              <span
                className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                style={all_done
                  ? { border: '1.5px solid #2dd4bf', backgroundColor: 'transparent' }
                  : { backgroundColor: '#2dd4bf' }
                }
              />
            )
          })()}
        </div>
      </button>
    )
  }

  // ── List view helpers ──────────────────────────────────────────────────────

  function list_item_group_key(item: ListItem): string {
    if (list_group === 'month') return item.date.slice(0, 7) // YYYY-MM
    if (list_group === 'type') {
      if (item.kind === 'financial') return FIN_KIND_GROUP[item.fin.kind] ?? FIN_DATE_LABELS[item.fin.kind] ?? item.fin.kind
      if (item.kind === 'event')     return item.ev.type.charAt(0).toUpperCase() + item.ev.type.slice(1) + 's'
      return 'Tasks'
    }
    // account grouping
    if (item.kind === 'financial') return acc_name_map[item.fin.accountId] || 'No account'
    return 'Personal'
  }

  function list_group_label(key: string): string {
    if (list_group === 'month') {
      const [y, m] = key.split('-').map(Number)
      return format(new Date(y, m - 1, 1), 'MMMM yyyy')
    }
    return key
  }

  function render_list_item(item: ListItem) {
    const date_label = (() => {
      const d = new Date(item.date + 'T00:00:00')
      if (item.date === today_str) return 'Today'
      return format(d, 'd MMM')
    })()

    const border_color = (() => {
      if (item.kind === 'financial') return fin_color(item.fin.kind).border_l
      if (item.kind === 'task')      return 'border-l-teal-400'
      return 'border-l-transparent'
    })()

    const ev_color = item.kind === 'event' ? EVENT_COLORS[item.ev.type] : undefined

    const label = (() => {
      if (item.kind === 'financial') return item.fin.label || FIN_DATE_LABELS[item.fin.kind] || item.fin.kind
      if (item.kind === 'event')     return item.ev.title
      return item.task.title
    })()

    const sub = (() => {
      if (item.kind === 'financial') {
        const amt = parseFloat(item.fin.amount)
        const acc = acc_name_map[item.fin.accountId]
        const parts = []
        if (amt > 0) parts.push(fmt_currency(amt, settings.currencySymbol))
        if (acc)     parts.push(acc)
        return parts.join('  ·  ') || null
      }
      if (item.kind === 'event') {
        const yr  = parseInt(item.date.slice(0, 4))
        return event_subtitle(item.ev, yr)
      }
      return null
    })()

    return (
      <div
        key={`${item.kind}_${item.kind === 'financial' ? item.fin.sourceId + item.fin.kind : item.kind === 'event' ? item.ev.id : item.task.id}_${item.date}`}
        className={`flex items-center gap-3 bg-white dark:bg-gray-800 rounded-xl px-3 py-2.5 shadow-sm border border-gray-100 dark:border-gray-700 border-l-4 ${border_color}`}
      >
        {ev_color ? (
          <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: ev_color }} />
        ) : (
          <span className={`w-2 h-2 rounded-full flex-shrink-0 ${item.kind === 'financial' ? fin_color(item.fin.kind).dot : 'bg-teal-400'}`} />
        )}
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{label}</p>
          {sub && <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{sub}</p>}
        </div>
        <span className="text-xs font-medium text-gray-400 dark:text-gray-500 flex-shrink-0 bg-gray-50 dark:bg-gray-700 px-2 py-1 rounded-lg">{date_label}</span>
      </div>
    )
  }

  function render_list_view() {
    if (list_loading) {
      return (
        <div className="flex items-center justify-center py-20">
          <div className="w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
        </div>
      )
    }

    if (list_error) {
      return (
        <div className="mx-4 my-3 p-3 bg-red-50 dark:bg-red-900/30 rounded-xl flex items-center justify-between gap-3">
          <p className="text-xs text-red-600 dark:text-red-400">{list_error}</p>
          <button onClick={() => void load_list_items()} className="text-xs text-red-600 dark:text-red-400 font-medium underline shrink-0">Retry</button>
        </div>
      )
    }

    // Build grouped structure
    const groups: Array<{ key: string; items: ListItem[] }> = []
    const group_map = new Map<string, ListItem[]>()

    for (const item of list_items) {
      const key = list_item_group_key(item)
      if (!group_map.has(key)) {
        group_map.set(key, [])
        groups.push({ key, items: group_map.get(key)! })
      }
      group_map.get(key)!.push(item)
    }

    if (groups.length === 0) {
      return <div className="flex items-center justify-center py-20 text-sm text-gray-400 dark:text-gray-500">Nothing upcoming</div>
    }

    return (
      <div className="px-4 pb-24 space-y-6">
        {groups.map(({ key, items }) => (
          <div key={key}>
            <div className="flex items-center justify-between mb-2">
              <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide">
                {list_group_label(key)}
              </p>
              <span className="text-xs text-gray-300 dark:text-gray-600">{items.length}</span>
            </div>
            <div className="space-y-1.5">
              {items.map(render_list_item)}
            </div>
          </div>
        ))}
      </div>
    )
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col h-full bg-gray-50 dark:bg-gray-800">
      <NotificationPrompt />

      {/* Top nav: prev/title/next */}
      <div className="flex items-center justify-between px-4 py-3 bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-700">
        <button
          onClick={nav_prev}
          className="p-2 rounded-full hover:bg-gray-100 dark:hover:bg-gray-700 active:bg-gray-200 dark:active:bg-gray-600"
          aria-label="Previous"
        >
          <svg className="w-5 h-5 text-gray-600 dark:text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path d="M15 18l-6-6 6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>
        <h1 className="text-base font-semibold text-gray-900 dark:text-white">
          {main_view === 'list' ? 'Upcoming' : nav_label()}
        </h1>
        <div className="flex items-center gap-0.5">
          <button
            onClick={() => ics_input_ref.current?.click()}
            className="p-2 rounded-full hover:bg-gray-100 dark:hover:bg-gray-700 active:bg-gray-200 dark:active:bg-gray-600"
            aria-label="Import .ics file"
            title="Import birthdays / anniversaries from .ics"
          >
            {/* upload / import icon */}
            <svg className="w-4 h-4 text-gray-500 dark:text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1M12 12V3m0 0l-3 3m3-3l3 3" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>
          <button
            onClick={nav_next}
            className="p-2 rounded-full hover:bg-gray-100 dark:hover:bg-gray-700 active:bg-gray-200 dark:active:bg-gray-600"
            aria-label="Next"
          >
            <svg className="w-5 h-5 text-gray-600 dark:text-gray-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path d="M9 18l6-6-6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>
        </div>
      </div>

      {/* View toggle bar */}
      <div className="bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-700 px-4 py-2 flex items-center justify-between gap-2">
        {/* Calendar / List toggle */}
        <div className="flex gap-1 bg-gray-100 dark:bg-gray-700 rounded-lg p-0.5">
          {(['calendar', 'list'] as const).map(v => (
            <button
              key={v}
              onClick={() => set_main_view(v)}
              className={`px-3 py-1 rounded-md text-xs font-medium transition-colors capitalize
                ${main_view === v ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-sm' : 'text-gray-500 dark:text-gray-400'}`}
            >
              {v}
            </button>
          ))}
        </div>

        {/* Sub-view (calendar only) or grouping (list only) */}
        {main_view === 'calendar' ? (
          <div className="flex gap-1 bg-gray-100 dark:bg-gray-700 rounded-lg p-0.5">
            {(['day', 'week', 'month'] as const).map(v => (
              <button
                key={v}
                onClick={() => set_cal_sub(v)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors capitalize
                  ${cal_sub === v ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-sm' : 'text-gray-500 dark:text-gray-400'}`}
              >
                {v}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex gap-1 bg-gray-100 dark:bg-gray-700 rounded-lg p-0.5">
            {(['month', 'type', 'account'] as const).map(v => (
              <button
                key={v}
                onClick={() => set_list_group(v)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors capitalize
                  ${list_group === v ? 'bg-white dark:bg-gray-900 text-gray-900 dark:text-white shadow-sm' : 'text-gray-500 dark:text-gray-400'}`}
              >
                {v}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ── Calendar view ─────────────────────────────────────────────────── */}
      {main_view === 'calendar' && (
        <div className="flex-1 overflow-y-auto">

          {/* Month view */}
          {cal_sub === 'month' && (
            <>
              {/* Day-of-week headers */}
              <div className="grid grid-cols-7 px-2 bg-white dark:bg-gray-900">
                {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => (
                  <div key={d} className="text-center text-xs font-medium text-gray-400 dark:text-gray-500 py-1">{d}</div>
                ))}
              </div>
              {/* Grid */}
              <div className="grid grid-cols-7 px-2 bg-white dark:bg-gray-900 pb-2">
                {month_days.map(day => render_day_cell(day, !isSameMonth(day, current)))}
              </div>
              {/* Day detail */}
              {render_day_detail()}
            </>
          )}

          {/* Week view */}
          {cal_sub === 'week' && (
            <>
              <div className="grid grid-cols-7 px-2 bg-white dark:bg-gray-900">
                {['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(d => (
                  <div key={d} className="text-center text-xs font-medium text-gray-400 dark:text-gray-500 py-1">{d}</div>
                ))}
              </div>
              <div className="grid grid-cols-7 px-2 bg-white dark:bg-gray-900 pb-2">
                {week_days.map(day => render_day_cell(day, false))}
              </div>
              {render_day_detail()}
            </>
          )}

          {/* Day view */}
          {cal_sub === 'day' && render_day_detail()}

        </div>
      )}

      {/* ── List view ─────────────────────────────────────────────────────── */}
      {main_view === 'list' && (
        <div className="flex-1 overflow-y-auto pt-3">
          {render_list_view()}
        </div>
      )}

      {/* Event form modal */}
      {show_form && (
        <EventForm
          initial={editing_event}
          initial_date={selected_date}
          onSave={handle_event_saved}
          onClose={() => { set_show_form(false); set_editing_event(null) }}
        />
      )}

      {/* Hidden ICS file input */}
      <input
        ref={ics_input_ref}
        type="file"
        accept=".ics"
        className="hidden"
        onChange={handle_ics_change}
      />

      {/* ICS import modal */}
      {show_import_modal && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/40">
          <div className="bg-white dark:bg-gray-900 rounded-t-2xl max-h-[80vh] flex flex-col">
            {/* Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-700">
              <div>
                <h2 className="text-sm font-semibold text-gray-900 dark:text-white">Import from .ics</h2>
                <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
                  {import_events.length === 0
                    ? 'No events found'
                    : `${import_events.length} event${import_events.length === 1 ? '' : 's'} found`}
                </p>
              </div>
              <button
                onClick={() => { set_show_import_modal(false); set_import_events([]) }}
                className="p-1.5 rounded-full hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-400 dark:text-gray-500"
                aria-label="Close"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path d="M6 18L18 6M6 6l12 12" strokeWidth="2" strokeLinecap="round"/>
                </svg>
              </button>
            </div>

            {/* Select-all bar */}
            {import_events.length > 0 && (
              <div className="flex items-center justify-between px-4 py-2 bg-gray-50 dark:bg-gray-800 border-b border-gray-100 dark:border-gray-700">
                <span className="text-xs text-gray-500 dark:text-gray-400">
                  {import_selected.size} of {import_events.length} selected
                </span>
                <button
                  className="text-xs text-indigo-600 font-medium"
                  onClick={() => {
                    if (import_selected.size === import_events.length) {
                      set_import_selected(new Set())
                    } else {
                      set_import_selected(new Set(import_events.map(e => e.uid)))
                    }
                  }}
                >
                  {import_selected.size === import_events.length ? 'Deselect all' : 'Select all'}
                </button>
              </div>
            )}

            {/* Event list */}
            <div className="overflow-y-auto flex-1">
              {import_events.length === 0 ? (
                <p className="text-sm text-gray-400 dark:text-gray-500 text-center py-10 px-4">
                  No yearly birthdays or anniversaries found in this file.
                </p>
              ) : (
                <ul className="divide-y divide-gray-50 dark:divide-gray-700">
                  {import_events.map(ev => {
                    const checked = import_selected.has(ev.uid)
                    const type_label = ev.type === 'birthday' ? 'Birthday' : ev.type === 'anniversary' ? 'Anniversary' : 'Event'
                    const type_color = ev.type === 'birthday'
                      ? 'bg-orange-50 dark:bg-orange-900/20 text-orange-600'
                      : ev.type === 'anniversary'
                      ? 'bg-pink-50 dark:bg-pink-900/20 text-pink-600'
                      : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400'
                    // Format date as "Mar 15" with optional birth year
                    const [, mm_str, dd_str] = ev.date.split('-')
                    const date_label = format(new Date(`2000-${mm_str}-${dd_str}T00:00:00`), 'MMM d')
                    const year_label = ev.start_year ? ` · ${ev.start_year}` : ''
                    return (
                      <li key={ev.uid}>
                        <button
                          className="w-full flex items-center gap-3 px-4 py-3 text-left active:bg-gray-50 dark:active:bg-gray-700"
                          onClick={() => toggle_import_item(ev.uid)}
                        >
                          {/* Checkbox */}
                          <span className={`w-5 h-5 rounded border-2 flex items-center justify-center flex-shrink-0
                            ${checked ? 'bg-indigo-600 border-indigo-600' : 'border-gray-300 dark:border-gray-600'}`}
                          >
                            {checked && (
                              <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path d="M5 13l4 4L19 7" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
                              </svg>
                            )}
                          </span>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{ev.title}</p>
                            <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">{date_label}{year_label}</p>
                          </div>
                          <span className={`text-xs font-medium px-2 py-0.5 rounded-full flex-shrink-0 ${type_color}`}>
                            {type_label}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>

            {/* Footer */}
            <div className="flex gap-2 px-4 py-3 border-t border-gray-100 dark:border-gray-700 pb-safe">
              <button
                onClick={() => { set_show_import_modal(false); set_import_events([]) }}
                className="flex-1 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 text-sm font-medium text-gray-600 dark:text-gray-300"
              >
                Cancel
              </button>
              <button
                onClick={() => { void handle_import_confirm() }}
                disabled={import_selected.size === 0 || import_loading}
                className="flex-1 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-medium disabled:opacity-50"
              >
                {import_loading ? 'Importing…' : `Import ${import_selected.size > 0 ? import_selected.size : ''}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
