import { useState, useEffect } from 'react'
import {
  format, addMonths, differenceInMonths,
  subWeeks, startOfWeek, endOfWeek, eachDayOfInterval,
} from 'date-fns'
import { useSyncRefresh } from '../hooks/useSyncRefresh'
import {
  Bar, XAxis, YAxis, Tooltip, ResponsiveContainer,
  ReferenceLine, Line, ComposedChart,
} from 'recharts'
import {
  list_accounts, compute_all_balances,
  list_loans, list_fds, list_rds, list_card_emis,
  list_income_sources, save_income_source,
  list_investments, list_bills,
  list_insurances, list_subscriptions,
} from '../lib/money'
import {
  fd_maturity_date, fd_net_maturity,
  rd_maturity_date, rd_net_maturity,
} from '../lib/finance'
import { list_tasks } from '../lib/tasks'
import { db } from '../lib/db'
import { compute_forecast, monthly_summary } from '../lib/forecast'
import type { MonthSummary } from '../lib/forecast'
import type {
  ForecastItem, IncomeSource, Investment, Loan, FD, RD,
  Account, CreditCard, Bill, TaskLog, Task, Insurance, Subscription,
} from '../lib/types'
import { fmt_currency, fmt_currency_compact } from '../lib/settings'
import { useSettings } from '../hooks/useSettings'
import { SyncIndicator } from '../components/SyncIndicator'

interface WhatIfItem {
  id: string
  label: string
  amount: string
  month: string
}

export function ReportsPage() {
  const settings = useSettings()
  const [active_tab, set_active_tab] = useState<'forecast' | 'net_worth' | 'reports'>('forecast')
  const [summaries,  set_summaries]  = useState<MonthSummary[]>([])
  const [loading,    set_loading]    = useState(true)
  const [total_balance, set_total_balance] = useState(0)

  const [expanded_month, set_expanded_month] = useState<string | null>(null)

  const [income_sources,   set_income_sources]   = useState<IncomeSource[]>([])
  const [editing_override, set_editing_override] = useState<string | null>(null)
  const [override_input,   set_override_input]   = useState('')

  // Net worth + shared data
  const [nw_accounts,     set_nw_accounts]     = useState<(Account | CreditCard)[]>([])
  const [nw_balances,     set_nw_balances]     = useState<Record<string, number>>({})
  const [nw_loans,        set_nw_loans]        = useState<Loan[]>([])
  const [nw_fds,          set_nw_fds]          = useState<FD[]>([])
  const [nw_rds,          set_nw_rds]          = useState<RD[]>([])
  const [nw_investments,  set_nw_investments]  = useState<Investment[]>([])

  // Reports-specific state
  const [rpt_bills,            set_rpt_bills]            = useState<Bill[]>([])
  const [rpt_insurances,       set_rpt_insurances]       = useState<Insurance[]>([])
  const [rpt_subscriptions,    set_rpt_subscriptions]    = useState<Subscription[]>([])
  const [rpt_tasks,            set_rpt_tasks]            = useState<Task[]>([])
  const [rpt_task_logs,        set_rpt_task_logs]        = useState<TaskLog[]>([])
  const [rpt_loading,          set_rpt_loading]          = useState(false)

  const [what_if_items,       set_what_if_items]       = useState<WhatIfItem[]>([])
  const [expanded_commitment, set_expanded_commitment] = useState<string | null>(null)
  const [show_what_if_form, set_show_what_if_form] = useState(false)
  const [wi_label,          set_wi_label]          = useState('')
  const [wi_amount,         set_wi_amount]         = useState('')
  const [wi_sign,           set_wi_sign]           = useState<'in' | 'out'>('out')
  const [wi_month,          set_wi_month]          = useState(() => {
    const next = addMonths(new Date(), 1)
    return format(next, 'yyyy-MM')
  })

  const today_str = format(new Date(), 'yyyy-MM-dd')
  const refresh_key = useSyncRefresh()

  useEffect(() => {
    void load_forecast()
  }, [what_if_items, refresh_key])

  useEffect(() => {
    if (active_tab === 'reports') void load_reports()
  }, [active_tab])

  async function load_forecast() {
    set_loading(true)
    try {
      const [acc, balances, loans, fds, rds, emis, sources, inv, bills_data, insurances, subscriptions] = await Promise.all([
        list_accounts(),
        compute_all_balances(),
        list_loans(),
        list_fds(),
        list_rds(),
        list_card_emis(),
        list_income_sources(),
        list_investments(),
        list_bills(),
        list_insurances(),
        list_subscriptions(),
      ])

      const acc_map     = new Map(acc.map(a => [a.id, a]))
      const agg_balance = Object.entries(balances).reduce((s, [id, b]) =>
        acc_map.get(id)?.type === 'credit_card' ? s : s + b, 0,
      )
      set_total_balance(agg_balance)
      set_income_sources(sources)
      set_nw_accounts(acc)
      set_nw_balances(balances)
      set_nw_loans(loans)
      set_nw_fds(fds)
      set_nw_rds(rds)
      set_nw_investments(inv)
      set_rpt_bills(bills_data)
      set_rpt_insurances(insurances)
      set_rpt_subscriptions(subscriptions)

      const forecast_items = compute_forecast(
        12, acc, loans, fds, rds, emis, sources, today_str, inv, bills_data,
        insurances, subscriptions,
      )

      const wi_forecast: ForecastItem[] = what_if_items.map(wi => ({
        date: wi.month + '-01',
        source: wi.id,
        accountId: '',
        amount: wi.amount,
        confidence: 'estimated' as const,
        label: wi.label + ' (what-if)',
      }))

      const all_items = [...forecast_items, ...wi_forecast].sort((a, b) => a.date.localeCompare(b.date))
      const month_sums = monthly_summary(all_items, agg_balance, 12, today_str)
      set_summaries(month_sums)
    } finally {
      set_loading(false)
    }
  }

  async function load_reports() {
    set_rpt_loading(true)
    try {
      const [tasks, logs] = await Promise.all([
        list_tasks(),
        db.taskLogs.filter(l => l.deletedAt === null).toArray(),
      ])
      set_rpt_tasks(tasks.filter(t => t.active))
      set_rpt_task_logs(logs)
    } finally {
      set_rpt_loading(false)
    }
  }

  function add_what_if() {
    if (!wi_label.trim() || !parseFloat(wi_amount)) return
    const amount = wi_sign === 'out'
      ? `-${parseFloat(wi_amount)}`
      : String(parseFloat(wi_amount))
    const item: WhatIfItem = {
      id: 'wi_' + Date.now(),
      label: wi_label.trim(),
      amount,
      month: wi_month,
    }
    set_what_if_items(prev => [...prev, item])
    set_wi_label('')
    set_wi_amount('')
    set_show_what_if_form(false)
  }

  function remove_what_if(id: string) {
    set_what_if_items(prev => prev.filter(w => w.id !== id))
  }

  async function save_override(source_id: string, year_month: string) {
    const src = income_sources.find(s => s.id === source_id)
    if (!src) return
    const amount = parseFloat(override_input)
    if (!amount || isNaN(amount)) { set_editing_override(null); return }
    const existing = src.monthlyOverrides ?? []
    const updated_overrides = [
      ...existing.filter(o => o.yearMonth !== year_month),
      { yearMonth: year_month, amount: amount.toFixed(2) },
    ]
    await save_income_source({ ...src, monthlyOverrides: updated_overrides })
    set_editing_override(null)
    await load_forecast()
  }

  const chart_data = summaries.map(s => ({
    month:    format(new Date(s.year_month + '-15'), 'MMM'),
    inflows:  Math.round(s.inflows),
    outflows: Math.round(s.outflows),
    balance:  Math.round(s.closing),
  }))

  // ── Reports tab computed data ─────────────────────────────────────────────

  const now = new Date()

  // 1. Loan progress
  const active_loans       = nw_loans.filter(l => !l.deletedAt)
  const total_monthly_income = income_sources
    .filter(s => !s.deletedAt)
    .reduce((s, src) => s + parseFloat(src.expectedAmount), 0)
  const total_monthly_emi  = active_loans.reduce((s, l) => s + parseFloat(l.emiAmount), 0)
  const emi_income_pct     = total_monthly_income > 0
    ? Math.round(total_monthly_emi / total_monthly_income * 100) : null

  // 2. FD/RD maturity timeline
  const maturity_chart_data = (() => {
    const now_ym  = format(now, 'yyyy-MM')
    const end_ym  = format(addMonths(now, 24), 'yyyy-MM')
    const map: Record<string, { fd: number; rd: number }> = {}

    for (const fd of nw_fds.filter(f => !f.deletedAt)) {
      const ym = fd_maturity_date(fd).slice(0, 7)
      if (ym >= now_ym && ym <= end_ym) {
        map[ym] = map[ym] ?? { fd: 0, rd: 0 }
        map[ym].fd += fd_net_maturity(fd).toNumber()
      }
    }
    for (const rd of nw_rds.filter(r => !r.deletedAt)) {
      const ym = rd_maturity_date(rd).slice(0, 7)
      if (ym >= now_ym && ym <= end_ym) {
        map[ym] = map[ym] ?? { fd: 0, rd: 0 }
        map[ym].rd += rd_net_maturity(rd).toNumber()
      }
    }

    return Object.entries(map)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([ym, v]) => ({
        month: format(new Date(ym + '-15'), 'MMM yy'),
        fd:    Math.round(v.fd),
        rd:    Math.round(v.rd),
      }))
  })()

  // 3. Monthly commitments breakdown
  const commitments = (() => {
    const loans_amt = active_loans.reduce((s, l) => {
      if (l.tenureMonths === 0) return s + parseFloat(l.emiAmount)   // open-ended, always active
      const elapsed = Math.max(0, differenceInMonths(now, new Date(l.startDate)))
      return elapsed < l.tenureMonths ? s + parseFloat(l.emiAmount) : s
    }, 0)
    const sip_amt = nw_investments.filter(i => !i.deletedAt && i.monthlyAmount)
      .reduce((s, i) => s + parseFloat(i.monthlyAmount!), 0)
    const rd_amt = nw_rds.filter(r => !r.deletedAt).reduce((s, r) => {
      const has_pending = r.installments.some(
        i => i.status === 'scheduled' || i.status === 'shifted',
      )
      return has_pending ? s + parseFloat(r.monthlyInstallment) : s
    }, 0)
    const BILL_CYCLE_MONTHS: Record<string, number> = { monthly: 1, quarterly: 3, half_yearly: 6, yearly: 12 }
    const bills_amt = rpt_bills.filter(b => !b.deletedAt)
      .reduce((s, b) => {
        const months = BILL_CYCLE_MONTHS[b.cycle ?? 'monthly'] ?? 1
        return s + parseFloat(b.amount) / months
      }, 0)

    // Monthly-equivalent: normalize insurance premiums by frequency
    const INS_FREQ: Record<string, number> = { monthly: 1, quarterly: 3, half_yearly: 6, annual: 12 }
    const ins_amt = rpt_insurances.filter(i => !i.deletedAt)
      .reduce((s, i) => s + parseFloat(i.premium) / (INS_FREQ[i.frequency] ?? 1), 0)

    // Monthly-equivalent: normalize subscription amounts by cycle
    const sub_amt = rpt_subscriptions.filter(s => !s.deletedAt)
      .reduce((s, sub) => {
        const amt = parseFloat(sub.amount)
        if (sub.cycle === 'weekly')     return s + (amt * 52) / 12
        if (sub.cycle === 'quarterly')  return s + amt / 3
        if (sub.cycle === 'annual')     return s + amt / 12
        return s + amt // monthly
      }, 0)

    const committed = loans_amt + sip_amt + rd_amt + bills_amt + ins_amt + sub_amt
    const free      = Math.max(0, total_monthly_income - committed)
    return { loans_amt, sip_amt, rd_amt, bills_amt, ins_amt, sub_amt, committed, free }
  })()

  // 4. Investment portfolio by type
  const inv_by_type = (() => {
    const groups: Record<string, { invested: number; current: number }> = {}
    const labels: Record<string, string> = {
      sip: 'SIP', mutual_fund: 'Mutual Fund', stock: 'Stock', other: 'Other',
    }
    for (const inv of nw_investments.filter(i => !i.deletedAt)) {
      const key = labels[inv.type] ?? 'Other'
      groups[key] = groups[key] ?? { invested: 0, current: 0 }
      groups[key].invested += parseFloat(inv.invested)
      groups[key].current  += parseFloat(inv.currentValue)
    }
    return Object.entries(groups).map(([type, v]) => ({
      type,
      invested: Math.round(v.invested),
      current:  Math.round(v.current),
      gain_pct: v.invested > 0
        ? ((v.current - v.invested) / v.invested * 100).toFixed(1) : '0.0',
    }))
  })()

  // 5. Bill tracker — last 6 months
  const bill_months = Array.from({ length: 6 }, (_, i) =>
    format(addMonths(now, i - 5), 'yyyy-MM'),
  )
  const active_bills = rpt_bills.filter(b => !b.deletedAt)

  // 6. Task completion trend — last 8 weeks
  const task_trend_data = (() => {
    const weeks: Array<{ week: string; done: number; skipped: number }> = []
    for (let i = 7; i >= 0; i--) {
      const ws    = startOfWeek(subWeeks(now, i), { weekStartsOn: 1 })
      const we    = endOfWeek(ws, { weekStartsOn: 1 })
      const days  = eachDayOfInterval({ start: ws, end: we })
      let done = 0, skipped = 0
      for (const day of days) {
        const ds = format(day, 'yyyy-MM-dd')
        for (const log of rpt_task_logs) {
          if (log.date === ds) {
            if (log.status === 'done')    done++
            else if (log.status === 'skipped') skipped++
          }
        }
      }
      weeks.push({ week: format(ws, 'd MMM'), done, skipped })
    }
    return weeks
  })()

  const total_done    = task_trend_data.reduce((s, w) => s + w.done, 0)
  const total_skipped = task_trend_data.reduce((s, w) => s + w.skipped, 0)
  const completion_rate = (total_done + total_skipped) > 0
    ? Math.round(total_done / (total_done + total_skipped) * 100) : null

  // ── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="flex flex-col h-full">
      <div className="px-4 pt-4 pb-2 flex items-center justify-between">
        <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Reports</h1>
        <SyncIndicator />
      </div>

      {/* Tab bar */}
      <div className="flex border-b border-gray-100 dark:border-gray-700 mx-4">
        {(['forecast', 'net_worth', 'reports'] as const).map(tab => (
          <button
            key={tab}
            onClick={() => set_active_tab(tab)}
            className={`flex-1 py-2.5 text-sm font-medium transition-colors capitalize ${
              active_tab === tab
                ? 'text-indigo-600 border-b-2 border-indigo-600'
                : 'text-gray-500 dark:text-gray-400'
            }`}
          >
            {tab === 'net_worth' ? 'Net Worth' : tab.charAt(0).toUpperCase() + tab.slice(1)}
          </button>
        ))}
      </div>

      {/* ── Forecast tab ──────────────────────────────────────────────────── */}
      {active_tab === 'forecast' && (
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex-1 flex items-center justify-center py-20">
              <div className="w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : (
            <div className="pb-6">
              <div className="px-4 py-4 border-b border-gray-100 dark:border-gray-700">
                <p className="text-xs text-gray-400 dark:text-gray-500 mb-0.5">Current balance (all accounts)</p>
                <p className={`text-2xl font-bold ${total_balance >= 0 ? 'text-gray-900 dark:text-white' : 'text-red-600'}`}>
                  {total_balance >= 0 ? '' : '−'}{fmt_currency(total_balance, settings.currencySymbol)}
                </p>
              </div>

              {summaries.length > 0 && (
                <div className="px-2 pt-4 pb-2">
                  <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide px-2 mb-3">12-month projection</p>
                  <ResponsiveContainer width="100%" height={200}>
                    <ComposedChart data={chart_data} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                      <XAxis dataKey="month" tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 10 }} tickFormatter={v => fmt_currency_compact(v as number, settings.currencySymbol)} axisLine={false} tickLine={false} width={48} />
                      <Tooltip
                        formatter={(value: number, name: string) => [fmt_currency(value, settings.currencySymbol), name]}
                        labelStyle={{ fontSize: 12 }}
                        contentStyle={{ fontSize: 12, border: '1px solid #e5e7eb', borderRadius: 8 }}
                      />
                      <ReferenceLine y={0} stroke="#e5e7eb" />
                      <Bar dataKey="inflows"  name="Inflows"  fill="#22c55e" radius={[2, 2, 0, 0]} maxBarSize={20} />
                      <Bar dataKey="outflows" name="Outflows" fill="#ef4444" radius={[2, 2, 0, 0]} maxBarSize={20} />
                      <Line type="monotone" dataKey="balance" name="Balance" stroke="#6366f1" dot={false} strokeWidth={2} />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              )}

              {/* What-if chips */}
              {what_if_items.length > 0 && (
                <div className="px-4 pb-2 flex flex-wrap gap-2">
                  {what_if_items.map(wi => (
                    <div key={wi.id} className="flex items-center gap-1.5 bg-amber-50 dark:bg-amber-900/30 border border-amber-200 rounded-full px-3 py-1">
                      <span className="text-xs text-amber-700 dark:text-amber-300">{wi.label} · {parseFloat(wi.amount) > 0 ? '+' : '−'}{fmt_currency(Math.abs(parseFloat(wi.amount)), settings.currencySymbol)}</span>
                      <button onClick={() => remove_what_if(wi.id)} className="text-amber-400 text-xs font-bold">×</button>
                    </div>
                  ))}
                </div>
              )}

              {/* What-if form */}
              {show_what_if_form ? (
                <div className="mx-4 mb-3 bg-amber-50 dark:bg-amber-900/30 border border-amber-200 rounded-xl p-3 space-y-2">
                  <p className="text-xs font-semibold text-amber-700 dark:text-amber-300 uppercase tracking-wide">What-if scenario</p>
                  <input
                    type="text"
                    value={wi_label}
                    onChange={e => set_wi_label(e.target.value)}
                    placeholder="Description (e.g. New EMI)"
                    className="w-full text-sm border border-gray-200 dark:border-gray-600 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white dark:bg-gray-800 dark:text-gray-100"
                    autoFocus
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={wi_amount}
                      onChange={e => set_wi_amount(e.target.value)}
                      placeholder={`Amount (${settings.currencySymbol})`}
                      className="flex-1 text-sm border border-gray-200 dark:border-gray-600 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white dark:bg-gray-800 dark:text-gray-100"
                    />
                    <select
                      value={wi_sign}
                      onChange={e => set_wi_sign(e.target.value as 'in' | 'out')}
                      className="text-sm border border-gray-200 dark:border-gray-600 rounded-lg px-2 py-2 bg-white dark:bg-gray-800 dark:text-gray-100 focus:outline-none"
                    >
                      <option value="out">Outflow</option>
                      <option value="in">Inflow</option>
                    </select>
                  </div>
                  <input
                    type="month"
                    value={wi_month}
                    onChange={e => set_wi_month(e.target.value)}
                    className="w-full text-sm border border-gray-200 dark:border-gray-600 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white dark:bg-gray-800 dark:text-gray-100"
                  />
                  <div className="flex gap-3">
                    <button onClick={add_what_if} className="text-sm font-semibold text-indigo-600">Add</button>
                    <button onClick={() => set_show_what_if_form(false)} className="text-sm text-gray-400 dark:text-gray-500">Cancel</button>
                  </div>
                </div>
              ) : (
                <div className="px-4 pb-3">
                  <button
                    onClick={() => set_show_what_if_form(true)}
                    className="text-xs font-medium text-amber-600 border border-amber-200 rounded-full px-3 py-1"
                  >
                    + Add what-if scenario
                  </button>
                </div>
              )}

              {/* Monthly table */}
              <div className="px-4">
                <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-2">Month by month</p>
                <div className="space-y-1">
                  {summaries.map(s => {
                    const is_expanded = expanded_month === s.year_month
                    const month_label = format(new Date(s.year_month + '-15'), 'MMMM yyyy')
                    return (
                      <div key={s.year_month} className={`rounded-xl overflow-hidden ${s.has_shortfall ? 'bg-red-50 dark:bg-red-900/20 border border-red-100 dark:border-red-800' : 'bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-700'}`}>
                        <button
                          onClick={() => set_expanded_month(is_expanded ? null : s.year_month)}
                          className="w-full px-4 py-3 text-left"
                        >
                          <div className="flex items-center justify-between">
                            <div>
                              <p className={`text-sm font-semibold ${s.has_shortfall ? 'text-red-700' : 'text-gray-800 dark:text-gray-100'}`}>
                                {month_label}
                              </p>
                              <p className="text-xs text-gray-400 dark:text-gray-500">
                                In {fmt_currency_compact(s.inflows, settings.currencySymbol)} · Out {fmt_currency_compact(s.outflows, settings.currencySymbol)}
                              </p>
                            </div>
                            <div className="text-right">
                              <p className={`text-sm font-bold ${s.closing >= 0 ? 'text-gray-800 dark:text-gray-100' : 'text-red-600'}`}>
                                {s.closing >= 0 ? '' : '−'}{fmt_currency(s.closing, settings.currencySymbol)}
                              </p>
                              <p className="text-xs text-gray-400 dark:text-gray-500">end balance</p>
                            </div>
                          </div>
                        </button>

                        {is_expanded && (
                          <div className="border-t border-gray-100 dark:border-gray-700 divide-y divide-gray-50 dark:divide-gray-700">
                            <div className="flex items-center justify-between px-4 py-2.5 bg-gray-50 dark:bg-gray-800">
                              <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide">Opening balance</p>
                              <p className="text-sm font-semibold text-gray-600 dark:text-gray-300">
                                {s.opening >= 0 ? '' : '−'}{fmt_currency(s.opening, settings.currencySymbol)}
                              </p>
                            </div>
                            {s.items.length === 0 && (
                              <div className="px-4 py-3">
                                <p className="text-xs text-gray-400 dark:text-gray-500">No scheduled items this month.</p>
                              </div>
                            )}
                            {s.items.map((item, idx) => {
                              const amount     = parseFloat(item.amount)
                              const is_income  = income_sources.some(src => src.id === item.source)
                              const edit_key   = `${item.source}:${s.year_month}`
                              const is_editing = editing_override === edit_key
                              return (
                                <div key={idx} className="flex items-center justify-between px-4 py-2.5">
                                  <div className="flex-1 min-w-0">
                                    <p className="text-sm text-gray-700 dark:text-gray-200 truncate">{item.label}</p>
                                    <p className="text-xs text-gray-400 dark:text-gray-500">{format(new Date(item.date + 'T12:00:00'), 'd MMM')}{item.confidence === 'estimated' ? ' · est.' : ''}</p>
                                  </div>
                                  {is_editing ? (
                                    <div className="flex items-center gap-1.5 flex-shrink-0 ml-3">
                                      <input
                                        type="text"
                                        inputMode="decimal"
                                        value={override_input}
                                        onChange={e => set_override_input(e.target.value)}
                                        className="w-24 text-sm text-right border border-indigo-300 rounded-lg px-2 py-1 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:bg-gray-800 dark:text-gray-100 dark:border-indigo-500"
                                        autoFocus
                                      />
                                      <button
                                        onClick={() => void save_override(item.source, s.year_month)}
                                        className="text-xs font-semibold text-white bg-indigo-600 px-2 py-1 rounded-lg"
                                      >
                                        ✓
                                      </button>
                                      <button
                                        onClick={() => set_editing_override(null)}
                                        className="text-xs text-gray-400 dark:text-gray-500 px-1 py-1"
                                      >
                                        ✕
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="flex items-center gap-2 flex-shrink-0 ml-3">
                                      <p className={`text-sm font-semibold ${amount >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                                        {amount >= 0 ? '+' : '−'}{fmt_currency(Math.abs(amount), settings.currencySymbol)}
                                      </p>
                                      {is_income && (
                                        <button
                                          onClick={() => {
                                            set_override_input(Math.abs(amount).toFixed(0))
                                            set_editing_override(edit_key)
                                          }}
                                          className="text-gray-300 dark:text-gray-600 hover:text-gray-500 dark:hover:text-gray-400 text-xs leading-none"
                                          aria-label="Override amount"
                                        >
                                          ✎
                                        </button>
                                      )}
                                    </div>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>

                {summaries.length === 0 && (
                  <div className="text-center py-16">
                    <p className="text-gray-400 dark:text-gray-500 text-sm">No forecast data yet.</p>
                    <p className="text-gray-400 dark:text-gray-500 text-xs mt-1">Add loans, FDs, RDs, or income sources in your profile.</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── Net Worth tab ─────────────────────────────────────────────────── */}
      {active_tab === 'net_worth' && (() => {
        const acc_map = new Map(nw_accounts.map(a => [a.id, a]))

        const liquid = Object.entries(nw_balances).reduce((s, [id, b]) =>
          acc_map.get(id)?.type !== 'credit_card' ? s + b : s, 0,
        )
        const fd_value = nw_fds.filter(f => !f.deletedAt).reduce((s, f) =>
          s + parseFloat(f.principal), 0,
        )
        const rd_value = nw_rds.filter(r => !r.deletedAt).reduce((s, r) => {
          const paid_count = r.installments.filter(i => i.status === 'paid').length
          return s + paid_count * parseFloat(r.monthlyInstallment)
        }, 0)
        const inv_value = nw_investments.filter(i => !i.deletedAt).reduce((s, i) =>
          s + parseFloat(i.currentValue), 0,
        )
        const total_assets = liquid + fd_value + rd_value + inv_value

        const loan_liability = nw_loans.filter(l => !l.deletedAt).reduce((s, l) => {
          if (l.pendingPrincipal != null) return s + parseFloat(l.pendingPrincipal)
          if (l.tenureMonths === 0) return s + parseFloat(l.principal)
          let remaining: number
          if (l.lastEmiDateOverride) {
            remaining = Math.max(0, differenceInMonths(new Date(l.lastEmiDateOverride), now))
          } else {
            const months_elapsed = Math.max(0, differenceInMonths(now, new Date(l.startDate)))
            remaining = Math.max(0, l.tenureMonths - months_elapsed)
          }
          return s + remaining * parseFloat(l.emiAmount)
        }, 0)
        const cc_liability = Object.entries(nw_balances).reduce((s, [id, b]) =>
          acc_map.get(id)?.type === 'credit_card' ? s + Math.max(0, b) : s, 0,
        )
        const total_liabilities = loan_liability + cc_liability
        const net_worth = total_assets - total_liabilities

        return (
          <div className="flex-1 overflow-y-auto">
            <div className="px-4 py-6 space-y-4">
              <div className={`rounded-2xl px-5 py-5 text-center ${net_worth >= 0 ? 'bg-green-50 dark:bg-green-900/20' : 'bg-red-50 dark:bg-red-900/20'}`}>
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 dark:text-gray-500 mb-1">Net Worth</p>
                <p className={`text-3xl font-bold ${net_worth >= 0 ? 'text-green-700' : 'text-red-600'}`}>
                  {net_worth >= 0 ? '' : '−'}{fmt_currency(net_worth, settings.currencySymbol)}
                </p>
              </div>

              <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-700 rounded-2xl overflow-hidden">
                <div className="px-4 py-3 bg-gray-50 dark:bg-gray-800 flex items-center justify-between">
                  <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">Assets</p>
                  <p className="text-sm font-bold text-gray-800 dark:text-gray-100">{fmt_currency(total_assets, settings.currencySymbol)}</p>
                </div>
                <div className="divide-y divide-gray-50 dark:divide-gray-700">
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <p className="text-sm text-gray-600 dark:text-gray-300">Cash &amp; savings</p>
                    <p className={`text-sm font-semibold ${liquid >= 0 ? 'text-gray-800 dark:text-gray-100' : 'text-red-600'}`}>
                      {liquid >= 0 ? '' : '−'}{fmt_currency(liquid, settings.currencySymbol)}
                    </p>
                  </div>
                  {fd_value > 0 && (
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <p className="text-sm text-gray-600 dark:text-gray-300">Fixed deposits</p>
                      <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">{fmt_currency(fd_value, settings.currencySymbol)}</p>
                    </div>
                  )}
                  {rd_value > 0 && (
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <p className="text-sm text-gray-600 dark:text-gray-300">Recurring deposits</p>
                      <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">{fmt_currency(rd_value, settings.currencySymbol)}</p>
                    </div>
                  )}
                  {inv_value > 0 && (
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <p className="text-sm text-gray-600 dark:text-gray-300">Investments</p>
                      <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">{fmt_currency(inv_value, settings.currencySymbol)}</p>
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-700 rounded-2xl overflow-hidden">
                <div className="px-4 py-3 bg-gray-50 dark:bg-gray-800 flex items-center justify-between">
                  <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">Liabilities</p>
                  <p className="text-sm font-bold text-red-600">{fmt_currency(total_liabilities, settings.currencySymbol)}</p>
                </div>
                <div className="divide-y divide-gray-50 dark:divide-gray-700">
                  {loan_liability > 0 && (
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <p className="text-sm text-gray-600 dark:text-gray-300">Loans (remaining)</p>
                      <p className="text-sm font-semibold text-red-600">{fmt_currency(loan_liability, settings.currencySymbol)}</p>
                    </div>
                  )}
                  {cc_liability > 0 && (
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <p className="text-sm text-gray-600 dark:text-gray-300">Credit cards</p>
                      <p className="text-sm font-semibold text-red-600">{fmt_currency(cc_liability, settings.currencySymbol)}</p>
                    </div>
                  )}
                  {total_liabilities === 0 && (
                    <div className="px-4 py-3">
                      <p className="text-xs text-gray-400 dark:text-gray-500">No liabilities.</p>
                    </div>
                  )}
                </div>
              </div>

              {nw_investments.filter(i => !i.deletedAt).length > 0 && (
                <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-700 rounded-2xl overflow-hidden">
                  <div className="px-4 py-3 bg-gray-50 dark:bg-gray-800">
                    <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">Investment breakdown</p>
                  </div>
                  <div className="divide-y divide-gray-50 dark:divide-gray-700">
                    {nw_investments.filter(i => !i.deletedAt).map(inv => {
                      const gain     = parseFloat(inv.currentValue) - parseFloat(inv.invested)
                      const gain_pct = parseFloat(inv.invested) > 0
                        ? (gain / parseFloat(inv.invested)) * 100 : 0
                      return (
                        <div key={inv.id} className="flex items-center justify-between px-4 py-2.5">
                          <p className="text-sm text-gray-700 dark:text-gray-200">{inv.name}</p>
                          <div className="text-right">
                            <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">{fmt_currency(parseFloat(inv.currentValue), settings.currencySymbol)}</p>
                            <p className={`text-xs ${gain_pct >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                              {gain_pct >= 0 ? '+' : ''}{gain_pct.toFixed(1)}%
                            </p>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        )
      })()}

      {/* ── Reports tab ───────────────────────────────────────────────────── */}
      {active_tab === 'reports' && (
        <div className="flex-1 overflow-y-auto">
          {rpt_loading ? (
            <div className="flex items-center justify-center py-20">
              <div className="w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : (
            <div className="px-4 py-4 pb-24 space-y-6">

              {/* ── 1. Loan Progress ──────────────────────────────────────── */}
              {active_loans.length > 0 && (
                <section>
                  <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-3">Loan Progress</p>

                  {emi_income_pct !== null && (
                    <div className="flex items-center justify-between bg-indigo-50 dark:bg-indigo-900/30 rounded-xl px-4 py-3 mb-3">
                      <p className="text-sm text-indigo-700 dark:text-indigo-300">Monthly EMI burden</p>
                      <div className="text-right">
                        <p className="text-sm font-bold text-indigo-900 dark:text-indigo-200">{fmt_currency(total_monthly_emi, settings.currencySymbol)}</p>
                        <p className="text-xs text-indigo-500 dark:text-indigo-400">{emi_income_pct}% of income</p>
                      </div>
                    </div>
                  )}

                  <div className="space-y-3">
                    {active_loans.map(loan => {
                      const pending = loan.pendingPrincipal != null ? parseFloat(loan.pendingPrincipal) : null
                      const principal_val = parseFloat(loan.principal)
                      const use_pending = pending !== null
                      const pct = use_pending && principal_val > 0
                        ? Math.min(100, Math.round((1 - pending / principal_val) * 100))
                        : loan.tenureMonths > 0
                          ? Math.min(100, Math.round(Math.max(0, differenceInMonths(now, new Date(loan.startDate))) / loan.tenureMonths * 100))
                          : 0
                      const remaining_amt = use_pending ? pending : (() => {
                        const remaining_months = Math.max(0, loan.tenureMonths - Math.max(0, differenceInMonths(now, new Date(loan.startDate))))
                        return remaining_months * parseFloat(loan.emiAmount)
                      })()
                      return (
                        <div key={loan.id} className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-700 rounded-xl px-4 py-3">
                          <div className="flex items-center justify-between mb-2">
                            <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{loan.name}</p>
                            <span className="text-xs font-semibold text-indigo-600 bg-indigo-50 dark:bg-indigo-900/30 px-2 py-0.5 rounded-full">
                              {pct}% paid
                            </span>
                          </div>
                          <div className="w-full bg-gray-100 dark:bg-gray-700 rounded-full h-2 mb-2">
                            <div
                              className="bg-indigo-500 h-2 rounded-full transition-all"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <div className="flex items-center justify-between text-xs text-gray-400 dark:text-gray-500">
                            <span>EMI {fmt_currency(parseFloat(loan.emiAmount), settings.currencySymbol)}/mo</span>
                            <span>{fmt_currency(remaining_amt, settings.currencySymbol)} pending</span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </section>
              )}

              {/* ── 2. FD/RD Maturity Timeline ────────────────────────────── */}
              {maturity_chart_data.length > 0 ? (
                <section>
                  <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-3">Maturity Timeline (24 months)</p>
                  <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-700 rounded-xl px-2 py-3">
                    <ResponsiveContainer width="100%" height={180}>
                      <ComposedChart data={maturity_chart_data} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                        <XAxis dataKey="month" tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 10 }} tickFormatter={v => fmt_currency_compact(v as number, settings.currencySymbol)} axisLine={false} tickLine={false} width={48} />
                        <Tooltip
                          formatter={(value: number, name: string) => [fmt_currency(value, settings.currencySymbol), name]}
                          contentStyle={{ fontSize: 12, border: '1px solid #e5e7eb', borderRadius: 8 }}
                        />
                        <Bar dataKey="fd" name="FD" stackId="a" fill="#6366f1" radius={[0, 0, 0, 0]} maxBarSize={28} />
                        <Bar dataKey="rd" name="RD" stackId="a" fill="#a5b4fc" radius={[2, 2, 0, 0]} maxBarSize={28} />
                      </ComposedChart>
                    </ResponsiveContainer>
                    <div className="flex gap-4 justify-center mt-1">
                      <span className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                        <span className="w-3 h-3 rounded-sm bg-indigo-500 inline-block" /> FD
                      </span>
                      <span className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                        <span className="w-3 h-3 rounded-sm bg-indigo-200 inline-block" /> RD
                      </span>
                    </div>
                  </div>
                </section>
              ) : (nw_fds.length > 0 || nw_rds.length > 0) && (
                <section>
                  <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-3">Maturity Timeline</p>
                  <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-700 rounded-xl px-4 py-4 text-center">
                    <p className="text-sm text-gray-400 dark:text-gray-500">No FD/RD maturities in the next 24 months.</p>
                  </div>
                </section>
              )}

              {/* ── 3. Monthly Commitments ────────────────────────────────── */}
              {(commitments.committed > 0 || total_monthly_income > 0) && (
                <section>
                  <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-3">Monthly Commitments</p>
                  <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-700 rounded-xl overflow-hidden">
                    {total_monthly_income > 0 && (
                      <div className="px-4 py-3 border-b border-gray-50 dark:border-gray-700">
                        {/* Stacked proportional bar */}
                        <div className="flex h-3 rounded-full overflow-hidden mb-3 gap-px">
                          {commitments.loans_amt > 0 && (
                            <div className="bg-red-400 h-full" style={{ width: `${commitments.loans_amt / total_monthly_income * 100}%` }} />
                          )}
                          {commitments.sip_amt > 0 && (
                            <div className="bg-indigo-400 h-full" style={{ width: `${commitments.sip_amt / total_monthly_income * 100}%` }} />
                          )}
                          {commitments.rd_amt > 0 && (
                            <div className="bg-amber-400 h-full" style={{ width: `${commitments.rd_amt / total_monthly_income * 100}%` }} />
                          )}
                          {commitments.bills_amt > 0 && (
                            <div className="bg-orange-400 h-full" style={{ width: `${commitments.bills_amt / total_monthly_income * 100}%` }} />
                          )}
                          {commitments.ins_amt > 0 && (
                            <div className="bg-cyan-400 h-full" style={{ width: `${commitments.ins_amt / total_monthly_income * 100}%` }} />
                          )}
                          {commitments.sub_amt > 0 && (
                            <div className="bg-purple-400 h-full" style={{ width: `${commitments.sub_amt / total_monthly_income * 100}%` }} />
                          )}
                          {commitments.free > 0 && (
                            <div className="bg-green-200 h-full flex-1" />
                          )}
                        </div>
                        <div className="flex flex-wrap gap-x-4 gap-y-1">
                          {commitments.loans_amt > 0 && <span className="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400"><span className="w-2 h-2 rounded-sm bg-red-400 inline-block" /> EMIs</span>}
                          {commitments.sip_amt > 0  && <span className="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400"><span className="w-2 h-2 rounded-sm bg-indigo-400 inline-block" /> SIPs</span>}
                          {commitments.rd_amt > 0   && <span className="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400"><span className="w-2 h-2 rounded-sm bg-amber-400 inline-block" /> RDs</span>}
                          {commitments.bills_amt > 0 && <span className="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400"><span className="w-2 h-2 rounded-sm bg-orange-400 inline-block" /> Bills</span>}
                          {commitments.ins_amt > 0  && <span className="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400"><span className="w-2 h-2 rounded-sm bg-cyan-400 inline-block" /> Insurance</span>}
                          {commitments.sub_amt > 0  && <span className="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400"><span className="w-2 h-2 rounded-sm bg-purple-400 inline-block" /> Subscriptions</span>}
                          <span className="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400"><span className="w-2 h-2 rounded-sm bg-green-200 inline-block" /> Free</span>
                        </div>
                      </div>
                    )}
                    <div className="divide-y divide-gray-50 dark:divide-gray-700">
                      {commitments.loans_amt > 0 && (
                        <div>
                          <button
                            onClick={() => set_expanded_commitment(expanded_commitment === 'loans' ? null : 'loans')}
                            className="w-full flex items-center justify-between px-4 py-2.5"
                          >
                            <p className="text-sm text-gray-600 dark:text-gray-300">Loan EMIs</p>
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-semibold text-red-500">{fmt_currency(commitments.loans_amt, settings.currencySymbol)}</p>
                              <svg className={`w-3.5 h-3.5 text-gray-400 transition-transform ${expanded_commitment === 'loans' ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path d="M6 9l6 6 6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                              </svg>
                            </div>
                          </button>
                          {expanded_commitment === 'loans' && (
                            <div className="border-t border-gray-50 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-800/30 divide-y divide-gray-100 dark:divide-gray-700/50">
                              {active_loans.filter(l => {
                                if (l.tenureMonths === 0) return true
                                return Math.max(0, differenceInMonths(now, new Date(l.startDate))) < l.tenureMonths
                              }).map(loan => (
                                <div key={loan.id} className="flex items-center justify-between px-6 py-2">
                                  <p className="text-xs text-gray-500 dark:text-gray-400">{loan.name}</p>
                                  <p className="text-xs font-medium text-red-400">{fmt_currency(parseFloat(loan.emiAmount), settings.currencySymbol)}/mo</p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                      {commitments.sip_amt > 0 && (
                        <div>
                          <button
                            onClick={() => set_expanded_commitment(expanded_commitment === 'sips' ? null : 'sips')}
                            className="w-full flex items-center justify-between px-4 py-2.5"
                          >
                            <p className="text-sm text-gray-600 dark:text-gray-300">SIPs</p>
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-semibold text-indigo-600">{fmt_currency(commitments.sip_amt, settings.currencySymbol)}</p>
                              <svg className={`w-3.5 h-3.5 text-gray-400 transition-transform ${expanded_commitment === 'sips' ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path d="M6 9l6 6 6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                              </svg>
                            </div>
                          </button>
                          {expanded_commitment === 'sips' && (
                            <div className="border-t border-gray-50 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-800/30 divide-y divide-gray-100 dark:divide-gray-700/50">
                              {nw_investments.filter(i => !i.deletedAt && i.monthlyAmount).map(inv => (
                                <div key={inv.id} className="flex items-center justify-between px-6 py-2">
                                  <p className="text-xs text-gray-500 dark:text-gray-400">{inv.name}</p>
                                  <p className="text-xs font-medium text-indigo-500">{fmt_currency(parseFloat(inv.monthlyAmount!), settings.currencySymbol)}/mo</p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                      {commitments.rd_amt > 0 && (
                        <div>
                          <button
                            onClick={() => set_expanded_commitment(expanded_commitment === 'rds' ? null : 'rds')}
                            className="w-full flex items-center justify-between px-4 py-2.5"
                          >
                            <p className="text-sm text-gray-600 dark:text-gray-300">Recurring deposits</p>
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-semibold text-amber-600">{fmt_currency(commitments.rd_amt, settings.currencySymbol)}</p>
                              <svg className={`w-3.5 h-3.5 text-gray-400 transition-transform ${expanded_commitment === 'rds' ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path d="M6 9l6 6 6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                              </svg>
                            </div>
                          </button>
                          {expanded_commitment === 'rds' && (
                            <div className="border-t border-gray-50 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-800/30 divide-y divide-gray-100 dark:divide-gray-700/50">
                              {nw_rds.filter(r => !r.deletedAt && r.installments.some(i => i.status === 'scheduled' || i.status === 'shifted')).map(rd => (
                                <div key={rd.id} className="flex items-center justify-between px-6 py-2">
                                  <p className="text-xs text-gray-500 dark:text-gray-400">{rd.name}</p>
                                  <p className="text-xs font-medium text-amber-500">{fmt_currency(parseFloat(rd.monthlyInstallment), settings.currencySymbol)}/mo</p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                      {commitments.bills_amt > 0 && (
                        <div>
                          <button
                            onClick={() => set_expanded_commitment(expanded_commitment === 'bills' ? null : 'bills')}
                            className="w-full flex items-center justify-between px-4 py-2.5"
                          >
                            <p className="text-sm text-gray-600 dark:text-gray-300">Bills</p>
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-semibold text-orange-500">{fmt_currency(commitments.bills_amt, settings.currencySymbol)}</p>
                              <svg className={`w-3.5 h-3.5 text-gray-400 transition-transform ${expanded_commitment === 'bills' ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path d="M6 9l6 6 6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                              </svg>
                            </div>
                          </button>
                          {expanded_commitment === 'bills' && (
                            <div className="border-t border-gray-50 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-800/30 divide-y divide-gray-100 dark:divide-gray-700/50">
                              {rpt_bills.filter(b => !b.deletedAt).map(bill => {
                                const cycle_months: Record<string, number> = { monthly: 1, quarterly: 3, half_yearly: 6, yearly: 12 }
                                const months = cycle_months[bill.cycle ?? 'monthly'] ?? 1
                                const monthly_equiv = parseFloat(bill.amount) / months
                                return (
                                  <div key={bill.id} className="flex items-center justify-between px-6 py-2">
                                    <div>
                                      <p className="text-xs text-gray-500 dark:text-gray-400">{bill.name}</p>
                                      {months > 1 && (
                                        <p className="text-xs text-gray-400 dark:text-gray-500">{fmt_currency(parseFloat(bill.amount), settings.currencySymbol)} {bill.cycle?.replace('_', '-')}</p>
                                      )}
                                    </div>
                                    <p className="text-xs font-medium text-orange-400">{fmt_currency(monthly_equiv, settings.currencySymbol)}/mo</p>
                                  </div>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      )}
                      {commitments.ins_amt > 0 && (
                        <div>
                          <button
                            onClick={() => set_expanded_commitment(expanded_commitment === 'insurance' ? null : 'insurance')}
                            className="w-full flex items-center justify-between px-4 py-2.5"
                          >
                            <p className="text-sm text-gray-600 dark:text-gray-300">Insurance <span className="text-xs font-normal text-gray-400">(monthly avg)</span></p>
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-semibold text-cyan-600">{fmt_currency(commitments.ins_amt, settings.currencySymbol)}</p>
                              <svg className={`w-3.5 h-3.5 text-gray-400 transition-transform ${expanded_commitment === 'insurance' ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path d="M6 9l6 6 6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                              </svg>
                            </div>
                          </button>
                          {expanded_commitment === 'insurance' && (
                            <div className="border-t border-gray-50 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-800/30 divide-y divide-gray-100 dark:divide-gray-700/50">
                              {rpt_insurances.filter(i => !i.deletedAt).map(ins => {
                                const ins_freq: Record<string, number> = { monthly: 1, quarterly: 3, half_yearly: 6, annual: 12 }
                                const freq = ins_freq[ins.frequency] ?? 1
                                const monthly_equiv = parseFloat(ins.premium) / freq
                                return (
                                  <div key={ins.id} className="flex items-center justify-between px-6 py-2">
                                    <div>
                                      <p className="text-xs text-gray-500 dark:text-gray-400">{ins.name}</p>
                                      {freq > 1 && (
                                        <p className="text-xs text-gray-400 dark:text-gray-500">{fmt_currency(parseFloat(ins.premium), settings.currencySymbol)} {ins.frequency}</p>
                                      )}
                                    </div>
                                    <p className="text-xs font-medium text-cyan-500">{fmt_currency(monthly_equiv, settings.currencySymbol)}/mo</p>
                                  </div>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      )}
                      {commitments.sub_amt > 0 && (
                        <div>
                          <button
                            onClick={() => set_expanded_commitment(expanded_commitment === 'subscriptions' ? null : 'subscriptions')}
                            className="w-full flex items-center justify-between px-4 py-2.5"
                          >
                            <p className="text-sm text-gray-600 dark:text-gray-300">Subscriptions <span className="text-xs font-normal text-gray-400">(monthly avg)</span></p>
                            <div className="flex items-center gap-2">
                              <p className="text-sm font-semibold text-purple-600">{fmt_currency(commitments.sub_amt, settings.currencySymbol)}</p>
                              <svg className={`w-3.5 h-3.5 text-gray-400 transition-transform ${expanded_commitment === 'subscriptions' ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path d="M6 9l6 6 6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                              </svg>
                            </div>
                          </button>
                          {expanded_commitment === 'subscriptions' && (
                            <div className="border-t border-gray-50 dark:border-gray-700 bg-gray-50/50 dark:bg-gray-800/30 divide-y divide-gray-100 dark:divide-gray-700/50">
                              {rpt_subscriptions.filter(s => !s.deletedAt).map(sub => {
                                const amt = parseFloat(sub.amount)
                                let monthly_equiv: number
                                if (sub.cycle === 'weekly')         monthly_equiv = (amt * 52) / 12
                                else if (sub.cycle === 'quarterly') monthly_equiv = amt / 3
                                else if (sub.cycle === 'annual')    monthly_equiv = amt / 12
                                else                                monthly_equiv = amt
                                return (
                                  <div key={sub.id} className="flex items-center justify-between px-6 py-2">
                                    <div>
                                      <p className="text-xs text-gray-500 dark:text-gray-400">{sub.name}</p>
                                      {sub.cycle !== 'monthly' && (
                                        <p className="text-xs text-gray-400 dark:text-gray-500">{fmt_currency(amt, settings.currencySymbol)} {sub.cycle}</p>
                                      )}
                                    </div>
                                    <p className="text-xs font-medium text-purple-500">{fmt_currency(monthly_equiv, settings.currencySymbol)}/mo</p>
                                  </div>
                                )
                              })}
                            </div>
                          )}
                        </div>
                      )}
                      <div className="flex items-center justify-between px-4 py-2.5 bg-gray-50 dark:bg-gray-800">
                        <p className="text-sm font-semibold text-gray-700 dark:text-gray-200">Total committed</p>
                        <p className="text-sm font-bold text-gray-800 dark:text-gray-100">{fmt_currency(commitments.committed, settings.currencySymbol)}</p>
                      </div>
                      {total_monthly_income > 0 && (
                        <div className="flex items-center justify-between px-4 py-2.5">
                          <p className="text-sm text-gray-600 dark:text-gray-300">Free cash</p>
                          <p className={`text-sm font-semibold ${commitments.free > 0 ? 'text-green-600' : 'text-red-500'}`}>
                            {commitments.free > 0 ? '' : '−'}{fmt_currency(commitments.free, settings.currencySymbol)}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </section>
              )}

              {/* ── 4. Investment Portfolio ───────────────────────────────── */}
              {inv_by_type.length > 0 && (
                <section>
                  <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-3">Investment Portfolio</p>
                  <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-700 rounded-xl px-2 py-3">
                    <ResponsiveContainer width="100%" height={160}>
                      <ComposedChart data={inv_by_type} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                        <XAxis dataKey="type" tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 10 }} tickFormatter={v => fmt_currency_compact(v as number, settings.currencySymbol)} axisLine={false} tickLine={false} width={48} />
                        <Tooltip
                          formatter={(value: number, name: string) => [fmt_currency(value, settings.currencySymbol), name]}
                          contentStyle={{ fontSize: 12, border: '1px solid #e5e7eb', borderRadius: 8 }}
                        />
                        <Bar dataKey="invested" name="Invested" fill="#94a3b8" radius={[2, 2, 0, 0]} maxBarSize={24} />
                        <Bar dataKey="current"  name="Current"  fill="#6366f1" radius={[2, 2, 0, 0]} maxBarSize={24} />
                      </ComposedChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {inv_by_type.map(g => (
                      <div key={g.type} className="flex items-center justify-between bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-700 rounded-xl px-4 py-2.5">
                        <p className="text-sm text-gray-700 dark:text-gray-200">{g.type}</p>
                        <div className="text-right">
                          <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">{fmt_currency(g.current, settings.currencySymbol)}</p>
                          <p className={`text-xs ${parseFloat(g.gain_pct) >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                            {parseFloat(g.gain_pct) >= 0 ? '+' : ''}{g.gain_pct}%
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* ── 5. Bill Tracker ───────────────────────────────────────── */}
              {active_bills.length > 0 && (
                <section>
                  <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-3">Bill Tracker</p>
                  <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-700 rounded-xl overflow-hidden">
                    {/* Header row */}
                    <div className="flex border-b border-gray-100 dark:border-gray-700">
                      <div className="flex-1 px-4 py-2">
                        <p className="text-xs font-medium text-gray-400 dark:text-gray-500">Bill</p>
                      </div>
                      {bill_months.map(m => (
                        <div key={m} className="w-10 py-2 text-center">
                          <p className="text-xs font-medium text-gray-400 dark:text-gray-500">{format(new Date(m + '-15'), 'MMM')}</p>
                        </div>
                      ))}
                    </div>
                    {/* Bill rows */}
                    <div className="divide-y divide-gray-50 dark:divide-gray-700">
                      {active_bills.map(bill => (
                        <div key={bill.id} className="flex items-center">
                          <div className="flex-1 px-4 py-2.5 min-w-0">
                            <p className="text-sm text-gray-700 dark:text-gray-200 truncate">{bill.name}</p>
                            <p className="text-xs text-gray-400 dark:text-gray-500">{fmt_currency(parseFloat(bill.amount), settings.currencySymbol)}/mo</p>
                          </div>
                          {bill_months.map(m => {
                            const paid = bill.monthlyStatus?.some(s => s.yearMonth === m && s.paid) ?? false
                            const is_future = m > format(now, 'yyyy-MM')
                            return (
                              <div key={m} className="w-10 py-2.5 flex items-center justify-center">
                                {is_future ? (
                                  <span className="text-gray-200 dark:text-gray-700 text-sm">·</span>
                                ) : paid ? (
                                  <span className="text-green-500 text-sm font-bold">✓</span>
                                ) : (
                                  <span className="text-red-300 text-sm">✗</span>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                </section>
              )}

              {/* ── 6. Task Completion Trend ──────────────────────────────── */}
              {rpt_tasks.length > 0 && (
                <section>
                  <div className="flex items-center justify-between mb-3">
                    <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide">Task Completion (8 weeks)</p>
                    {completion_rate !== null && (
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                        completion_rate >= 70 ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-300'
                        : completion_rate >= 40 ? 'bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300'
                        : 'bg-red-100 dark:bg-red-900/30 text-red-600 dark:text-red-400'
                      }`}>
                        {completion_rate}% done
                      </span>
                    )}
                  </div>
                  <div className="bg-white dark:bg-gray-900 border border-gray-100 dark:border-gray-700 rounded-xl px-2 py-3">
                    <ResponsiveContainer width="100%" height={160}>
                      <ComposedChart data={task_trend_data} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                        <XAxis dataKey="week" tick={{ fontSize: 9 }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 10 }} axisLine={false} tickLine={false} width={24} allowDecimals={false} />
                        <Tooltip
                          contentStyle={{ fontSize: 12, border: '1px solid #e5e7eb', borderRadius: 8 }}
                        />
                        <Bar dataKey="done"    name="Done"    stackId="a" fill="#22c55e" radius={[0, 0, 0, 0]} maxBarSize={28} />
                        <Bar dataKey="skipped" name="Skipped" stackId="a" fill="#d1d5db" radius={[2, 2, 0, 0]} maxBarSize={28} />
                      </ComposedChart>
                    </ResponsiveContainer>
                    <div className="flex gap-4 justify-center mt-1">
                      <span className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                        <span className="w-3 h-3 rounded-sm bg-green-500 inline-block" /> Done
                      </span>
                      <span className="flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                        <span className="w-3 h-3 rounded-sm bg-gray-300 inline-block" /> Skipped
                      </span>
                    </div>
                  </div>
                  <div className="flex justify-between mt-2 px-1">
                    <p className="text-xs text-gray-400 dark:text-gray-500">{total_done} done</p>
                    <p className="text-xs text-gray-400 dark:text-gray-500">{total_skipped} skipped</p>
                  </div>
                </section>
              )}

              {/* Empty state */}
              {active_loans.length === 0 && maturity_chart_data.length === 0 &&
               commitments.committed === 0 && inv_by_type.length === 0 &&
               active_bills.length === 0 && rpt_tasks.length === 0 && (
                <div className="flex flex-col items-center justify-center py-20 text-center">
                  <p className="text-gray-400 dark:text-gray-500 text-sm">No data yet.</p>
                  <p className="text-gray-400 dark:text-gray-500 text-xs mt-1">Add loans, FDs, investments, bills, or tasks in your profile.</p>
                </div>
              )}

            </div>
          )}
        </div>
      )}
    </div>
  )
}
