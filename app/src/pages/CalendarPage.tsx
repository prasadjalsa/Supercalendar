import { useState, useEffect, useCallback } from 'react'
import {
  format, startOfMonth, endOfMonth, eachDayOfInterval,
  startOfWeek, endOfWeek, isSameMonth, isToday, addMonths, subMonths,
  addDays, subDays, addWeeks, subWeeks,
} from 'date-fns'
import { NotificationPrompt } from '../components/NotificationPrompt'
import { EventForm } from '../components/EventForm'
import { schedule_reminder_jobs, cancel_task_carry_reminder } from '../lib/notifications'
import {
  list_events_for_month, list_events_for_date,
  get_day_note, save_day_note_text, delete_event_local,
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
  list_insurances, list_subscriptions,
  save_bill, save_rd, save_insurance, save_subscription,
  save_income_source, save_transaction, save_account, save_loan,
  delete_transaction, find_tx_by_recurring,
} from '../lib/money'
import { compute_financial_dates } from '../lib/forecast'
import { useSyncRefresh } from '../hooks/useSyncRefresh'
import { fmt_currency } from '../lib/settings'
import { useSettings } from '../hooks/useSettings'
import { SyncIndicator } from '../components/SyncIndicator'
import type {
  CalendarEvent, FinancialDate, FinancialDateKind, Task, TaskLog,
  Loan, Bill, RD, Investment, Insurance, Subscription, IncomeSource,
  Account, CreditCard, Transaction,
} from '../lib/types'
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
  card_due:            { hex: '#ef4444', bg: 'bg-red-50 dark:bg-red-900/30',      border: 'border-red-100 dark:border-red-800',      text: 'text-red-700 dark:text-red-400',      border_l: 'border-l-red-400',    dot: 'bg-red-400' },
  loan_emi:            { hex: '#f43f5e', bg: 'bg-rose-50 dark:bg-rose-900/30',    border: 'border-rose-100 dark:border-rose-800',    text: 'text-rose-700 dark:text-rose-400',    border_l: 'border-l-rose-400',   dot: 'bg-rose-400' },
  card_emi:            { hex: '#f43f5e', bg: 'bg-rose-50 dark:bg-rose-900/30',    border: 'border-rose-100 dark:border-rose-800',    text: 'text-rose-700 dark:text-rose-400',    border_l: 'border-l-rose-400',   dot: 'bg-rose-400' },
  bill_due:            { hex: '#ec4899', bg: 'bg-pink-50 dark:bg-pink-900/30',    border: 'border-pink-100 dark:border-pink-800',    text: 'text-pink-700 dark:text-pink-400',    border_l: 'border-l-pink-400',   dot: 'bg-pink-400' },
  // Savings debits — orange/amber
  rd_debit:            { hex: '#f97316', bg: 'bg-orange-50 dark:bg-orange-900/30', border: 'border-orange-100 dark:border-orange-800', text: 'text-orange-700 dark:text-orange-400', border_l: 'border-l-orange-400', dot: 'bg-orange-400' },
  card_statement:      { hex: '#f59e0b', bg: 'bg-amber-50 dark:bg-amber-900/30',  border: 'border-amber-100 dark:border-amber-800',  text: 'text-amber-700 dark:text-amber-400',  border_l: 'border-l-amber-400',  dot: 'bg-amber-400' },
  // Investments — indigo/purple
  sip:                 { hex: '#6366f1', bg: 'bg-indigo-50 dark:bg-indigo-900/30', border: 'border-indigo-100 dark:border-indigo-800', text: 'text-indigo-700 dark:text-indigo-400', border_l: 'border-l-indigo-400', dot: 'bg-indigo-400' },
  subscription_renewal:{ hex: '#a855f7', bg: 'bg-purple-50 dark:bg-purple-900/30', border: 'border-purple-100 dark:border-purple-800', text: 'text-purple-700 dark:text-purple-400', border_l: 'border-l-purple-400', dot: 'bg-purple-400' },
  insurance_premium:   { hex: '#06b6d4', bg: 'bg-cyan-50 dark:bg-cyan-900/30',    border: 'border-cyan-100 dark:border-cyan-800',    text: 'text-cyan-700 dark:text-cyan-400',    border_l: 'border-l-cyan-400',   dot: 'bg-cyan-400' },
  // Maturities / inflows — green family
  fd_maturity:         { hex: '#22c55e', bg: 'bg-green-50 dark:bg-green-900/30',  border: 'border-green-100 dark:border-green-800',  text: 'text-green-700 dark:text-green-400',  border_l: 'border-l-green-400',  dot: 'bg-green-400' },
  rd_maturity:         { hex: '#10b981', bg: 'bg-emerald-50 dark:bg-emerald-900/30', border: 'border-emerald-100 dark:border-emerald-800', text: 'text-emerald-700 dark:text-emerald-400', border_l: 'border-l-emerald-400', dot: 'bg-emerald-400' },
  income:              { hex: '#22c55e', bg: 'bg-green-50 dark:bg-green-900/30',  border: 'border-green-100 dark:border-green-800',  text: 'text-green-700 dark:text-green-400',  border_l: 'border-l-green-400',  dot: 'bg-green-400' },
}
const FIN_COLOR_FALLBACK: KindColors = {
  hex: '#f59e0b', bg: 'bg-amber-50 dark:bg-amber-900/30', border: 'border-amber-100 dark:border-amber-800', text: 'text-amber-700 dark:text-amber-400', border_l: 'border-l-amber-400', dot: 'bg-amber-400',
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
  const [editing_note,  set_editing_note]  = useState(false)
  const [note_draft,    set_note_draft]    = useState('')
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

  // ── Finance objects (for action buttons on financial event cards)
  const [fin_loans,         set_fin_loans]         = useState<Loan[]>([])
  const [fin_bills,         set_fin_bills]         = useState<Bill[]>([])
  const [fin_rds,           set_fin_rds]           = useState<RD[]>([])
  const [fin_investments,   set_fin_investments]   = useState<Investment[]>([])
  const [fin_insurances,    set_fin_insurances]    = useState<Insurance[]>([])
  const [fin_subscriptions, set_fin_subscriptions] = useState<Subscription[]>([])
  const [fin_income,        set_fin_income]        = useState<IncomeSource[]>([])
  const [fin_accounts,      set_fin_accounts]      = useState<(Account | CreditCard)[]>([])
  const [action_saving,     set_action_saving]     = useState<string | null>(null)
  const [pick_account_for,  set_pick_account_for]  = useState<
    | { type: 'bill';         bill: Bill }
    | { type: 'loan';         loan: Loan }
    | { type: 'sip';          inv:  Investment }
    | { type: 'insurance';    ins:  Insurance }
    | { type: 'subscription'; sub:  Subscription }
    | null
  >(null)
  const [income_log_for,    set_income_log_for]    = useState<
    | { source: IncomeSource; amount: string; account_id: string | null }
    | null
  >(null)
  const [card_pay_for,      set_card_pay_for]      = useState<
    | { card: CreditCard; amount: string }
    | null
  >(null)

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
      const [acc, loans, fds, rds, emis, bills, investments, income_sources, insurances, subscriptions] = await Promise.all([
        list_accounts(), list_loans(), list_fds(), list_rds(), list_card_emis(), list_bills(),
        list_investments(), list_income_sources(),
        list_insurances(), list_subscriptions(),
      ])
      set_fin_accounts(acc)
      set_fin_loans(loans)
      set_fin_bills(bills)
      set_fin_rds(rds)
      set_fin_investments(investments)
      set_fin_insurances(insurances)
      set_fin_subscriptions(subscriptions)
      set_fin_income(income_sources)
      const fin = compute_financial_dates(range_start, range_end, acc, loans, fds, rds, emis, bills, investments, income_sources, insurances, subscriptions)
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
        const [acc, loans, fds, rds, emis, bills, investments, income_sources, insurances, subscriptions] = await Promise.all([
          list_accounts(), list_loans(), list_fds(), list_rds(), list_card_emis(), list_bills(),
          list_investments(), list_income_sources(),
          list_insurances(), list_subscriptions(),
        ])
        const fin = compute_financial_dates(range_start_str, range_end, acc, loans, fds, rds, emis, bills, investments, income_sources, insurances, subscriptions)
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
      const [acc, loans, fds, rds, emis, bills, all_events, all_tasks, investments, income_sources, insurances, subscriptions] = await Promise.all([
        list_accounts(), list_loans(), list_fds(), list_rds(), list_card_emis(), list_bills(),
        live(db.events).toArray(), list_tasks(),
        list_investments(), list_income_sources(),
        list_insurances(), list_subscriptions(),
      ])

      // Build account name lookup
      const name_map: Record<string, string> = {}
      for (const a of acc) name_map[a.id] = a.name
      set_acc_name_map(name_map)

      // Financial dates: deduplicate recurring to next occurrence only
      const fin_all = compute_financial_dates(today_str, range_end, acc, loans, fds, rds, emis, bills, investments, income_sources, insurances, subscriptions)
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
    void get_day_note(selected_date).then(n => {
      const text = n?.text ?? ''
      set_day_note(text)
      set_note_draft(text)
      set_editing_note(false)
    })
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

  async function handle_note_save() {
    set_note_saving(true)
    try {
      await save_day_note_text(selected_date, note_draft)
      set_day_note(note_draft)
      set_editing_note(false)
    } finally {
      set_note_saving(false)
    }
  }

  function handle_note_cancel() {
    set_note_draft(day_note)
    set_editing_note(false)
  }

  async function handle_task_log(task: Task, status: 'done' | 'skipped') {
    set_log_saving(task.id)
    try {
      await save_task_log(new_task_log(task.id, selected_date, status))
      if (status === 'done' && selected_date === today_str && uid) {
        void cancel_task_carry_reminder(uid, task.id)
      }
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

  // ── Financial action handlers ─────────────────────────────────────────────

  async function make_tx(account_id: string, amount: string, type: 'income' | 'expense' | 'transfer', note: string, date: string, to_account_id: string | null = null, recurring_id: string | null = null): Promise<void> {
    const tx = newRecord<Transaction>({
      date, amount, type, category: null, tags: [], paymentMethod: null,
      accountId: account_id, toAccountId: to_account_id, note,
      attachment: null, recurringId: recurring_id, emiId: null,
      originalTransactionId: null, reimbursable: false, taxTag: null,
    })
    await save_transaction(tx)
  }

  // Deletes all non-deleted transactions linked to a source on a specific date.
  async function delete_linked_tx(recurring_id: string, date: string): Promise<void> {
    const all = await db.transactions
      .filter(t => t.recurringId === recurring_id && t.date === date && t.deletedAt === null)
      .toArray()
    for (const tx of all) await delete_transaction(tx.id)
  }

  function handle_mark_bill_paid(fd: FinancialDate) {
    const bill = fin_bills.find(b => b.id === fd.sourceId)
    if (!bill) return
    if (bill.accountId) {
      void do_mark_bill_paid(bill, bill.accountId)
    } else {
      set_pick_account_for({ type: 'bill', bill })
    }
  }

  async function do_mark_bill_paid(bill: Bill, account_id: string) {
    set_action_saving(bill.id)
    try {
      const ym = selected_date.slice(0, 7)
      // Duplicate guard: skip if already paid this month
      if (bill.monthlyStatus.find(s => s.yearMonth === ym && s.paid)) {
        set_pick_account_for(null)
        return
      }
      await save_bill({ ...bill, monthlyStatus: [...bill.monthlyStatus, { yearMonth: ym, paid: true, paidDate: selected_date }] })
      await make_tx(account_id, bill.amount, 'expense', `${bill.name} – bill payment`, selected_date, null, bill.id)
      set_pick_account_for(null)
      await load_month()
    } catch (err) {
      console.error('Bill payment failed:', err)
    } finally {
      set_action_saving(null)
    }
  }

  async function handle_unlog_bill(fd: FinancialDate) {
    const bill = fin_bills.find(b => b.id === fd.sourceId)
    if (!bill) return
    set_action_saving(bill.id)
    try {
      const ym = selected_date.slice(0, 7)
      await save_bill({ ...bill, monthlyStatus: bill.monthlyStatus.filter(s => s.yearMonth !== ym) })
      await delete_linked_tx(bill.id, selected_date)
      await load_month()
    } catch (err) {
      console.error('Unlog bill failed:', err)
    } finally {
      set_action_saving(null)
    }
  }

  function handle_log_loan_emi(fd: FinancialDate) {
    const loan = fin_loans.find(l => l.id === fd.sourceId)
    if (!loan) return
    if (loan.payingAccountId) {
      void do_log_loan_emi(loan, loan.payingAccountId)
    } else {
      set_pick_account_for({ type: 'loan', loan })
    }
  }

  async function do_log_loan_emi(loan: Loan, account_id: string) {
    set_action_saving(loan.id)
    try {
      // Duplicate guard
      if (loan.paidDates?.includes(selected_date)) { set_pick_account_for(null); return }
      const updated_loan: Loan = { ...loan, paidDates: [...(loan.paidDates ?? []), selected_date] }
      await save_loan(updated_loan)
      await make_tx(account_id, loan.emiAmount, 'expense', `${loan.name} – EMI`, selected_date, null, loan.id)
      set_pick_account_for(null)
      await load_month()
    } catch (err) {
      console.error('Loan EMI log failed:', err)
    } finally {
      set_action_saving(null)
    }
  }

  async function handle_unlog_loan_emi(fd: FinancialDate) {
    const loan = fin_loans.find(l => l.id === fd.sourceId)
    if (!loan) return
    set_action_saving(loan.id)
    try {
      await save_loan({ ...loan, paidDates: (loan.paidDates ?? []).filter(d => d !== selected_date) })
      await delete_linked_tx(loan.id, selected_date)
      await load_month()
    } catch (err) {
      console.error('Unlog EMI failed:', err)
    } finally {
      set_action_saving(null)
    }
  }

  async function handle_log_rd(fd: FinancialDate) {
    const rd = fin_rds.find(r => r.id === fd.sourceId)
    if (!rd) return
    set_action_saving(rd.id)
    try {
      // Duplicate guard
      const existing_tx = await find_tx_by_recurring(rd.id, selected_date)
      if (existing_tx) { await load_month(); return }
      const updated_installments = rd.installments.map(inst =>
        inst.date === selected_date && inst.status === 'scheduled'
          ? { ...inst, status: 'paid' as const }
          : inst
      )
      await save_rd({ ...rd, installments: updated_installments })
      if (rd.debitAccountId) {
        await make_tx(rd.debitAccountId, rd.monthlyInstallment, 'expense', `${rd.name} – installment`, selected_date, null, rd.id)
      } else {
        console.warn('RD has no debitAccountId — installment marked paid but no transaction created')
      }
      await load_month()
    } catch (err) {
      console.error('RD log failed:', err)
    } finally {
      set_action_saving(null)
    }
  }

  async function handle_unlog_rd(fd: FinancialDate) {
    const rd = fin_rds.find(r => r.id === fd.sourceId)
    if (!rd) return
    set_action_saving(rd.id)
    try {
      const updated_installments = rd.installments.map(inst =>
        inst.date === selected_date && inst.status === 'paid'
          ? { ...inst, status: 'scheduled' as const }
          : inst
      )
      await save_rd({ ...rd, installments: updated_installments })
      await delete_linked_tx(rd.id, selected_date)
      await load_month()
    } catch (err) {
      console.error('Unlog RD failed:', err)
    } finally {
      set_action_saving(null)
    }
  }

  function handle_log_sip(fd: FinancialDate) {
    const inv = fin_investments.find(i => i.id === fd.sourceId)
    if (!inv?.monthlyAmount) return
    // SIP debits a BANK account (source) and credits the investment account (destination).
    // inv.accountId is the investment account — show picker to choose which bank to debit.
    set_pick_account_for({ type: 'sip', inv })
  }

  async function do_log_sip(inv: Investment, bank_account_id: string) {
    if (!inv.monthlyAmount) return
    set_action_saving(inv.id)
    try {
      // Duplicate guard
      const existing_tx = await find_tx_by_recurring(inv.id, selected_date)
      if (existing_tx) { set_pick_account_for(null); return }
      // Transfer from bank → investment account
      await make_tx(bank_account_id, inv.monthlyAmount, 'transfer', `${inv.name} – SIP`, selected_date, inv.accountId, inv.id)
      set_pick_account_for(null)
      await load_month()
    } catch (err) {
      console.error('SIP log failed:', err)
    } finally {
      set_action_saving(null)
    }
  }

  async function handle_unlog_sip(fd: FinancialDate) {
    const inv = fin_investments.find(i => i.id === fd.sourceId)
    if (!inv) return
    set_action_saving(inv.id)
    try {
      await delete_linked_tx(inv.id, selected_date)
      await load_month()
    } catch (err) {
      console.error('Unlog SIP failed:', err)
    } finally {
      set_action_saving(null)
    }
  }

  function handle_renew_insurance(fd: FinancialDate) {
    const ins = fin_insurances.find(i => i.id === fd.sourceId)
    if (!ins) return
    if (ins.accountId) {
      void do_renew_insurance(ins, ins.accountId)
    } else {
      set_pick_account_for({ type: 'insurance', ins })
    }
  }

  async function do_renew_insurance(ins: Insurance, account_id: string) {
    set_action_saving(ins.id)
    try {
      const freq_months: Record<string, number> = { monthly: 1, quarterly: 3, half_yearly: 6, annual: 12 }
      const months = freq_months[ins.frequency] ?? 12
      const new_date = format(addMonths(new Date(ins.nextDueDate + 'T00:00:00'), months), 'yyyy-MM-dd')
      await save_insurance({ ...ins, nextDueDate: new_date })
      await make_tx(account_id, ins.premium, 'expense', `${ins.name} – premium`, selected_date, null, ins.id)
      set_pick_account_for(null)
      await load_month()
    } catch (err) {
      console.error('Insurance renewal failed:', err)
    } finally {
      set_action_saving(null)
    }
  }

  function handle_renew_subscription(fd: FinancialDate) {
    const sub = fin_subscriptions.find(s => s.id === fd.sourceId)
    if (!sub) return
    if (sub.accountId) {
      void do_renew_subscription(sub, sub.accountId)
    } else {
      set_pick_account_for({ type: 'subscription', sub })
    }
  }

  async function do_renew_subscription(sub: Subscription, account_id: string) {
    set_action_saving(sub.id)
    try {
      let new_date: string
      if (sub.cycle === 'weekly') {
        new_date = format(addDays(new Date(sub.renewalDate + 'T00:00:00'), 7), 'yyyy-MM-dd')
      } else {
        const cycle_months: Record<string, number> = { monthly: 1, quarterly: 3, annual: 12 }
        const months = cycle_months[sub.cycle] ?? 1
        new_date = format(addMonths(new Date(sub.renewalDate + 'T00:00:00'), months), 'yyyy-MM-dd')
      }
      await save_subscription({ ...sub, renewalDate: new_date })
      await make_tx(account_id, sub.amount, 'expense', `${sub.name} – renewal`, selected_date, null, sub.id)
      set_pick_account_for(null)
      await load_month()
    } catch (err) {
      console.error('Subscription renewal failed:', err)
    } finally {
      set_action_saving(null)
    }
  }

  async function confirm_log_income() {
    if (!income_log_for) return
    const { source, amount, account_id } = income_log_for
    if (!account_id) return   // account selection is required
    set_action_saving(source.id)
    try {
      const ym = selected_date.slice(0, 7)
      // Duplicate guard: if already logged this month, update amount but don't create another transaction
      const already_logged = source.monthlyStatus?.find(s => s.yearMonth === ym)
      const existing = source.monthlyStatus ?? []
      const updated_status = already_logged
        ? existing.map(s => s.yearMonth === ym ? { ...s, actualAmount: amount, loggedDate: selected_date } : s)
        : [...existing, { yearMonth: ym, actualAmount: amount, loggedDate: selected_date }]
      await save_income_source({ ...source, monthlyStatus: updated_status })
      if (!already_logged) {
        await make_tx(account_id, amount, 'income', source.name, selected_date, null, source.id)
      }
      await load_month()
      set_income_log_for(null)
    } catch (err) {
      console.error('Income log failed:', err)
    } finally {
      set_action_saving(null)
    }
  }

  async function handle_unlog_income(fd: FinancialDate) {
    const src = fin_income.find(s => s.id === fd.sourceId)
    if (!src) return
    set_action_saving(src.id)
    try {
      const ym = selected_date.slice(0, 7)
      await save_income_source({ ...src, monthlyStatus: (src.monthlyStatus ?? []).filter(s => s.yearMonth !== ym) })
      await delete_linked_tx(src.id, selected_date)
      await load_month()
    } catch (err) {
      console.error('Unlog income failed:', err)
    } finally {
      set_action_saving(null)
    }
  }

  function handle_log_card_payment(fd: FinancialDate) {
    const card = fin_accounts.find(a => a.id === fd.sourceId && 'creditLimit' in a) as CreditCard | undefined
    if (!card) return
    // Pre-fill with remaining (statement - already paid), not the full amount
    const billed    = parseFloat(card.lastStatementAmount ?? '0')
    const already   = parseFloat(card.lastStatementPaid  ?? '0')
    const remaining = Math.max(0, billed - already)
    const pre_fill  = remaining > 0 ? remaining.toFixed(2) : fd.amount
    set_card_pay_for({ card, amount: pre_fill })
  }

  async function do_log_card_payment(card: CreditCard, account_id: string, amount: string) {
    set_action_saving(card.id)
    try {
      // Duplicate guard
      const existing_tx = await find_tx_by_recurring(card.id, selected_date)
      if (existing_tx) { set_card_pay_for(null); set_pick_account_for(null); return }
      // Accumulate paid amount instead of replacing; reduce openingBalance so MoneyPage balance updates
      const already_paid   = parseFloat(card.lastStatementPaid ?? '0')
      const new_paid       = (already_paid + parseFloat(amount)).toFixed(2)
      const new_balance    = Math.max(0, parseFloat(card.openingBalance ?? '0') - parseFloat(amount)).toFixed(2)
      await make_tx(account_id, amount, 'transfer', `${card.name} – payment`, selected_date, card.id, card.id)
      await save_account({ ...card, lastStatementPaid: new_paid, openingBalance: new_balance } as CreditCard)
      set_card_pay_for(null)
      set_pick_account_for(null)
      await load_month()
    } catch (err) {
      console.error('CC payment failed:', err)
    } finally {
      set_action_saving(null)
    }
  }

  async function handle_unlog_card_payment(fd: FinancialDate) {
    const card = fin_accounts.find(a => a.id === fd.sourceId && 'creditLimit' in a) as CreditCard | undefined
    if (!card) return
    set_action_saving(card.id)
    try {
      // Try recurringId first; fall back to note+date for transactions logged before the recurringId fix
      let tx = await find_tx_by_recurring(card.id, selected_date)
      if (!tx) {
        tx = await db.transactions
          .filter(t => t.date === selected_date && t.note === `${card.name} – payment` && t.deletedAt === null)
          .first()
      }
      if (tx) await delete_transaction(tx.id)
      // Restore openingBalance by the amount that was paid, then reset lastStatementPaid
      const refund         = parseFloat(card.lastStatementPaid ?? '0')
      const restored_bal   = (parseFloat(card.openingBalance ?? '0') + refund).toFixed(2)
      await save_account({ ...card, lastStatementPaid: '0', openingBalance: restored_bal } as CreditCard)
      await load_month()
    } catch (err) {
      console.error('Unlog CC payment failed:', err)
    } finally {
      set_action_saving(null)
    }
  }

  function confirm_pick_account(account_id: string) {
    if (!pick_account_for) return
    if (pick_account_for.type === 'bill')         void do_mark_bill_paid(pick_account_for.bill, account_id)
    else if (pick_account_for.type === 'loan')    void do_log_loan_emi(pick_account_for.loan, account_id)
    else if (pick_account_for.type === 'sip')     void do_log_sip(pick_account_for.inv, account_id)
    else if (pick_account_for.type === 'insurance')    void do_renew_insurance(pick_account_for.ins, account_id)
    else if (pick_account_for.type === 'subscription') void do_renew_subscription(pick_account_for.sub, account_id)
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
                const c         = fin_color(fd.kind)
                const is_inflow = fd.kind === 'income' || fd.kind === 'fd_maturity' || fd.kind === 'rd_maturity'
                const is_paid   = fd.status === 'paid'
                const saving    = action_saving === fd.sourceId
                const action_btn = (() => {
                  // Income: show Logged ✓ + Edit + Unlog when paid
                  if (fd.kind === 'income' && is_paid) {
                    const src = fin_income.find(s => s.id === fd.sourceId)
                    if (!src) return <span className="text-xs font-semibold text-green-600 dark:text-green-400">Logged ✓</span>
                    const logged_entry = src.monthlyStatus?.find(s => s.yearMonth === selected_date.slice(0, 7))
                    return (
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-green-600 dark:text-green-400">Logged ✓</span>
                        <button onClick={() => set_income_log_for({ source: src, amount: logged_entry?.actualAmount ?? fd.amount, account_id: null })} className="text-xs text-gray-400 dark:text-gray-500 underline">Edit</button>
                        <button disabled={saving} onClick={() => void handle_unlog_income(fd)} className="text-xs text-red-400 underline disabled:opacity-50">Unlog</button>
                      </div>
                    )
                  }
                  // All other paid types: show Paid ✓ + Unlog
                  if (is_paid) {
                    const unlog_fn =
                      fd.kind === 'bill_due'     ? () => void handle_unlog_bill(fd) :
                      fd.kind === 'loan_emi'     ? () => void handle_unlog_loan_emi(fd) :
                      fd.kind === 'rd_debit'     ? () => void handle_unlog_rd(fd) :
                      fd.kind === 'sip'          ? () => void handle_unlog_sip(fd) :
                      fd.kind === 'card_due'     ? () => void handle_unlog_card_payment(fd) :
                      null
                    return (
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-green-600 dark:text-green-400">Paid ✓</span>
                        {unlog_fn && <button disabled={saving} onClick={unlog_fn} className="text-xs text-red-400 underline disabled:opacity-50">Unlog</button>}
                      </div>
                    )
                  }
                  if (fd.kind === 'loan_emi') return (
                    <button disabled={saving} onClick={() => handle_log_loan_emi(fd)} className="text-xs font-semibold text-white bg-rose-500 px-2.5 py-1 rounded-lg disabled:opacity-50">{saving ? '…' : 'Log EMI'}</button>
                  )
                  if (fd.kind === 'bill_due') return (
                    <button disabled={saving} onClick={() => handle_mark_bill_paid(fd)} className="text-xs font-semibold text-white bg-pink-500 px-2.5 py-1 rounded-lg disabled:opacity-50">{saving ? '…' : 'Mark paid'}</button>
                  )
                  if (fd.kind === 'card_due') return (
                    <button disabled={saving} onClick={() => handle_log_card_payment(fd)} className="text-xs font-semibold text-white bg-red-500 px-2.5 py-1 rounded-lg disabled:opacity-50">{saving ? '…' : 'Log payment'}</button>
                  )
                  if (fd.kind === 'rd_debit') return (
                    <button disabled={saving} onClick={() => void handle_log_rd(fd)} className="text-xs font-semibold text-white bg-orange-500 px-2.5 py-1 rounded-lg disabled:opacity-50">{saving ? '…' : 'Log'}</button>
                  )
                  if (fd.kind === 'sip') {
                    const inv = fin_investments.find(inv_item => inv_item.id === fd.sourceId)
                    if (!inv?.monthlyAmount) return null
                    return (
                      <button disabled={saving} onClick={() => handle_log_sip(fd)} className="text-xs font-semibold text-white bg-indigo-500 px-2.5 py-1 rounded-lg disabled:opacity-50">{saving ? '…' : 'Log SIP'}</button>
                    )
                  }
                  if (fd.kind === 'insurance_premium') return (
                    <button disabled={saving} onClick={() => handle_renew_insurance(fd)} className="text-xs font-semibold text-white bg-cyan-500 px-2.5 py-1 rounded-lg disabled:opacity-50">{saving ? '…' : 'Renew'}</button>
                  )
                  if (fd.kind === 'subscription_renewal') return (
                    <button disabled={saving} onClick={() => handle_renew_subscription(fd)} className="text-xs font-semibold text-white bg-purple-500 px-2.5 py-1 rounded-lg disabled:opacity-50">{saving ? '…' : 'Renew'}</button>
                  )
                  if (fd.kind === 'income') {
                    const src = fin_income.find(s => s.id === fd.sourceId)
                    if (!src) return null
                    return (
                      <button disabled={saving} onClick={() => set_income_log_for({ source: src, amount: fd.amount, account_id: null })} className="text-xs font-semibold text-white bg-green-600 px-2.5 py-1 rounded-lg disabled:opacity-50">{saving ? '…' : 'Log'}</button>
                    )
                  }
                  return null
                })()
                return (
                  <div key={i} className={`rounded-xl px-3 py-2.5 border ${c.bg} ${c.border} ${is_paid ? 'opacity-70' : ''}`}>
                    <div className="flex items-center justify-between">
                      <p className={`text-sm font-medium ${is_paid ? 'line-through text-gray-400 dark:text-gray-500' : 'text-gray-700 dark:text-gray-200'}`}>
                        {fd.label || FIN_DATE_LABELS[fd.kind] || fd.kind}
                      </p>
                      {fd.amount && fd.amount !== '0' && (
                        <p className={`text-sm font-semibold ${c.text}`}>
                          {is_inflow ? '+' : ''}{fmt_currency(parseFloat(fd.amount), settings.currencySymbol)}
                        </p>
                      )}
                    </div>
                    {action_btn && (
                      <div className="flex justify-end mt-1.5">
                        {action_btn}
                      </div>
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
          {editing_note ? (
            <div>
              <textarea
                value={note_draft}
                onChange={e => set_note_draft(e.target.value)}
                autoFocus
                rows={3}
                className="w-full text-sm bg-white dark:bg-gray-800 dark:text-white dark:border-gray-600 dark:placeholder-gray-500 border border-gray-200 rounded-xl px-3 py-2.5 resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500"
                placeholder="Notes for this day…"
              />
              <div className="flex justify-end gap-2 mt-2">
                <button
                  onClick={handle_note_cancel}
                  className="text-xs text-gray-400 dark:text-gray-500 px-3 py-1.5 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  onClick={() => void handle_note_save()}
                  disabled={note_saving}
                  className="text-xs font-semibold text-white bg-indigo-600 px-3 py-1.5 rounded-lg disabled:opacity-50"
                >
                  {note_saving ? 'Saving…' : 'Save'}
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => { set_note_draft(day_note); set_editing_note(true) }}
              className="w-full text-left text-sm px-3 py-2.5 rounded-xl border border-dashed border-gray-200 dark:border-gray-600"
            >
              {day_note.trim() ? (
                <span className="text-gray-700 dark:text-gray-200 whitespace-pre-wrap">{day_note}</span>
              ) : (
                <span className="text-gray-400 dark:text-gray-500">Add a note…</span>
              )}
            </button>
          )}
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
        <div className="flex items-center gap-2">
          <SyncIndicator />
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

      {/* Account picker sheet — for bill/loan/sip/insurance/subscription when no account is linked */}
      {pick_account_for !== null && (
        <div className="fixed inset-0 z-50">
          <div className="absolute inset-0 bg-black/40" onClick={() => set_pick_account_for(null)} />
          <div
            className="absolute bottom-0 left-0 right-0 bg-white dark:bg-gray-900 rounded-t-2xl px-4 pt-3 max-h-[70vh] flex flex-col"
            style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom, 1.5rem))' }}
          >
            <div className="w-10 h-1 bg-gray-200 dark:bg-gray-700 rounded-full mx-auto mb-4" />
            <p className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-0.5">
              {pick_account_for.type === 'sip' ? 'Debit SIP from account' : 'Select account to debit'}
            </p>
            <p className="text-xs text-gray-400 dark:text-gray-500 mb-3">
              {pick_account_for.type === 'bill'         ? pick_account_for.bill.name :
               pick_account_for.type === 'loan'         ? pick_account_for.loan.name :
               pick_account_for.type === 'sip'          ? pick_account_for.inv.name :
               pick_account_for.type === 'insurance'    ? pick_account_for.ins.name :
               pick_account_for.type === 'subscription' ? pick_account_for.sub.name : ''}
            </p>
            <div className="space-y-2 overflow-y-auto flex-1 mb-3">
              {fin_accounts
                // SIP must debit from a bank/cash account (transfer to investment); all other types allow CC too
                .filter(a => a.deletedAt === null && (pick_account_for.type === 'sip' ? !('creditLimit' in a) : true))
                .map(acc => (
                <button
                  key={acc.id}
                  onClick={() => confirm_pick_account(acc.id)}
                  className="w-full text-left px-3 py-2.5 rounded-xl border border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-sm text-gray-800 dark:text-gray-100"
                >
                  {acc.name}
                </button>
              ))}
            </div>
            <button onClick={() => set_pick_account_for(null)} className="w-full text-sm text-gray-500 dark:text-gray-400 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 mb-1">Cancel</button>
          </div>
        </div>
      )}

      {/* Income log sheet — log actual income received for a month */}
      {income_log_for !== null && (
        <div className="fixed inset-0 z-50">
          <div className="absolute inset-0 bg-black/40" onClick={() => set_income_log_for(null)} />
          <div
            className="absolute bottom-0 left-0 right-0 bg-white dark:bg-gray-900 rounded-t-2xl px-4 pt-3"
            style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom, 1.5rem))' }}
          >
            <div className="w-10 h-1 bg-gray-200 dark:bg-gray-700 rounded-full mx-auto mb-4" />
            <p className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-0.5">Log income</p>
            <p className="text-xs text-gray-400 dark:text-gray-500 mb-3">{income_log_for.source.name}</p>
            <input
              type="number"
              inputMode="decimal"
              value={income_log_for.amount}
              onChange={e => set_income_log_for({ ...income_log_for, amount: e.target.value })}
              className="w-full text-sm bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-2.5 mb-3 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:text-white dark:placeholder-gray-500"
              placeholder="Amount received"
            />
            <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">Credit to account:</p>
            <div className="space-y-2 max-h-40 overflow-y-auto mb-3">
              {fin_accounts.filter(a => !('creditLimit' in a)).map(acc => (
                <button
                  key={acc.id}
                  onClick={() => set_income_log_for({ ...income_log_for, account_id: acc.id })}
                  className={`w-full text-left px-3 py-2.5 rounded-xl border text-sm
                    ${income_log_for.account_id === acc.id
                      ? 'border-green-300 dark:border-green-600 bg-green-50 dark:bg-green-900/30 text-green-700 dark:text-green-300'
                      : 'border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-gray-800 dark:text-gray-100'
                    }`}
                >
                  {acc.name}
                </button>
              ))}
            </div>
            <div className="flex gap-2">
              <button onClick={() => set_income_log_for(null)} className="flex-1 text-sm text-gray-500 dark:text-gray-400 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700">Cancel</button>
              <button
                disabled={action_saving === income_log_for.source.id || !income_log_for.amount}
                onClick={() => void confirm_log_income()}
                className="flex-1 text-sm font-semibold text-white bg-indigo-600 py-2.5 rounded-xl disabled:opacity-50"
              >
                {action_saving === income_log_for.source.id ? 'Saving…' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Card payment sheet — shows amount + account selection */}
      {card_pay_for !== null && (
        <div className="fixed inset-0 z-50">
          <div className="absolute inset-0 bg-black/40" onClick={() => set_card_pay_for(null)} />
          <div
            className="absolute bottom-0 left-0 right-0 bg-white dark:bg-gray-900 rounded-t-2xl px-4 pt-3"
            style={{ paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom, 1.5rem))' }}
          >
            <div className="w-10 h-1 bg-gray-200 dark:bg-gray-700 rounded-full mx-auto mb-4" />
            <p className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-0.5">Log card payment</p>
            <p className="text-xs text-gray-400 dark:text-gray-500 mb-3">{card_pay_for.card.name}</p>
            <input
              type="number"
              inputMode="decimal"
              value={card_pay_for.amount}
              onChange={e => set_card_pay_for({ ...card_pay_for, amount: e.target.value })}
              className="w-full text-sm bg-gray-50 dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl px-3 py-2.5 mb-3 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:text-white dark:placeholder-gray-500"
              placeholder="Amount paid"
            />
            {card_pay_for.card.payingAccountId ? (
              <div className="flex gap-2">
                <button onClick={() => set_card_pay_for(null)} className="flex-1 text-sm text-gray-500 dark:text-gray-400 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700">Cancel</button>
                <button
                  disabled={action_saving === card_pay_for.card.id || !card_pay_for.amount}
                  onClick={() => void do_log_card_payment(card_pay_for.card, card_pay_for.card.payingAccountId!, card_pay_for.amount)}
                  className="flex-1 text-sm font-semibold text-white bg-red-600 py-2.5 rounded-xl disabled:opacity-50"
                >
                  {action_saving === card_pay_for.card.id ? 'Saving…' : 'Save'}
                </button>
              </div>
            ) : (
              <>
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">Select account to pay from:</p>
                <div className="space-y-2 max-h-40 overflow-y-auto mb-3">
                  {fin_accounts.filter(a => !('creditLimit' in a)).map(acc => (
                    <button
                      key={acc.id}
                      disabled={action_saving === card_pay_for.card.id || !card_pay_for.amount}
                      onClick={() => void do_log_card_payment(card_pay_for.card, acc.id, card_pay_for.amount)}
                      className="w-full text-left px-3 py-2.5 rounded-xl border border-gray-100 dark:border-gray-700 bg-gray-50 dark:bg-gray-800 text-sm text-gray-800 dark:text-gray-100 disabled:opacity-50"
                    >
                      {acc.name}
                    </button>
                  ))}
                </div>
                <button onClick={() => set_card_pay_for(null)} className="w-full text-sm text-gray-500 dark:text-gray-400 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700">Cancel</button>
              </>
            )}
          </div>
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
    </div>
  )
}
