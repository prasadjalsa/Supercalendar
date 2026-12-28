import { useState, useEffect } from 'react'
import { format, addMonths, differenceInMonths } from 'date-fns'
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
} from '../lib/money'
import { compute_forecast, monthly_summary } from '../lib/forecast'
import type { MonthSummary } from '../lib/forecast'
import type { ForecastItem, IncomeSource, Investment, Loan, FD, RD, Account, CreditCard } from '../lib/types'

function fmt_inr_compact(n: number): string {
  if (Math.abs(n) >= 100000) return `₹${(n / 100000).toFixed(1)}L`
  if (Math.abs(n) >= 1000)   return `₹${(n / 1000).toFixed(0)}K`
  return `₹${Math.round(n).toLocaleString('en-IN')}`
}

function fmt_inr(n: number): string {
  return `₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
}

interface WhatIfItem {
  id: string
  label: string
  amount: string   // positive=inflow, negative=outflow
  month: string    // YYYY-MM
}

export function ReportsPage() {
  const [active_tab, set_active_tab] = useState<'forecast' | 'net_worth' | 'reports'>('forecast')
  const [summaries,  set_summaries]  = useState<MonthSummary[]>([])
  const [loading,    set_loading]    = useState(true)
  const [total_balance, set_total_balance] = useState(0)

  const [expanded_month, set_expanded_month] = useState<string | null>(null)

  const [income_sources,   set_income_sources]   = useState<IncomeSource[]>([])
  // key = `${source_id}:${year_month}`
  const [editing_override, set_editing_override] = useState<string | null>(null)
  const [override_input,   set_override_input]   = useState('')

  // Net worth data
  const [nw_accounts,     set_nw_accounts]     = useState<(Account | CreditCard)[]>([])
  const [nw_balances,     set_nw_balances]     = useState<Record<string, number>>({})
  const [nw_loans,        set_nw_loans]        = useState<Loan[]>([])
  const [nw_fds,          set_nw_fds]          = useState<FD[]>([])
  const [nw_rds,          set_nw_rds]          = useState<RD[]>([])
  const [nw_investments,  set_nw_investments]  = useState<Investment[]>([])

  const [what_if_items,     set_what_if_items]     = useState<WhatIfItem[]>([])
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
    load_forecast()
  }, [what_if_items, refresh_key])

  async function load_forecast() {
    set_loading(true)
    try {
      const [acc, balances, loans, fds, rds, emis, sources, inv, bills_data] = await Promise.all([
        list_accounts(),
        compute_all_balances(),
        list_loans(),
        list_fds(),
        list_rds(),
        list_card_emis(),
        list_income_sources(),
        list_investments(),
        list_bills(),
      ])

      const acc_map     = new Map(acc.map(a => [a.id, a]))
      // Starting balance is liquid cash only — CC bills appear as explicit forecast outflows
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

      const forecast_items = compute_forecast(
        12, acc, loans, fds, rds, emis, sources, today_str, inv, bills_data,
      )

      // Merge in what-if items
      const wi_forecast: ForecastItem[] = what_if_items.map(wi => ({
        date: wi.month + '-01',   // first of the chosen month as a proxy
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

  // Build chart data
  const chart_data = summaries.map(s => ({
    month: format(new Date(s.year_month + '-15'), 'MMM'),
    inflows:  Math.round(s.inflows),
    outflows: Math.round(s.outflows),
    balance:  Math.round(s.closing),
  }))

  return (
    <div className="flex flex-col h-full">
      <div className="px-4 pt-4 pb-2">
        <h1 className="text-xl font-semibold text-gray-900">Reports</h1>
      </div>

      {/* Tab bar */}
      <div className="flex border-b border-gray-100 mx-4">
        <button
          onClick={() => set_active_tab('forecast')}
          className={`flex-1 py-2.5 text-sm font-medium transition-colors ${
            active_tab === 'forecast'
              ? 'text-indigo-600 border-b-2 border-indigo-600'
              : 'text-gray-500'
          }`}
        >
          Forecast
        </button>
        <button
          onClick={() => set_active_tab('net_worth')}
          className={`flex-1 py-2.5 text-sm font-medium transition-colors ${
            active_tab === 'net_worth'
              ? 'text-indigo-600 border-b-2 border-indigo-600'
              : 'text-gray-500'
          }`}
        >
          Net Worth
        </button>
        <button
          onClick={() => set_active_tab('reports')}
          className={`flex-1 py-2.5 text-sm font-medium transition-colors ${
            active_tab === 'reports'
              ? 'text-indigo-600 border-b-2 border-indigo-600'
              : 'text-gray-500'
          }`}
        >
          Reports
        </button>
      </div>

      {/* Reports placeholder */}
      {active_tab === 'reports' && (
        <div className="flex-1 flex items-center justify-center">
          <p className="text-sm text-gray-400">Charts and analytics built in Phase 7.</p>
        </div>
      )}

      {/* Net Worth tab */}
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

        const now = new Date()
        const loan_liability = nw_loans.filter(l => !l.deletedAt).reduce((s, l) => {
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

              {/* Net worth headline */}
              <div className={`rounded-2xl px-5 py-5 text-center ${net_worth >= 0 ? 'bg-green-50' : 'bg-red-50'}`}>
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-400 mb-1">Net Worth</p>
                <p className={`text-3xl font-bold ${net_worth >= 0 ? 'text-green-700' : 'text-red-600'}`}>
                  {net_worth >= 0 ? '' : '−'}{fmt_inr(net_worth)}
                </p>
              </div>

              {/* Assets */}
              <div className="bg-white border border-gray-100 rounded-2xl overflow-hidden">
                <div className="px-4 py-3 bg-gray-50 flex items-center justify-between">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Assets</p>
                  <p className="text-sm font-bold text-gray-800">{fmt_inr(total_assets)}</p>
                </div>
                <div className="divide-y divide-gray-50">
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <p className="text-sm text-gray-600">Cash &amp; savings</p>
                    <p className={`text-sm font-semibold ${liquid >= 0 ? 'text-gray-800' : 'text-red-600'}`}>
                      {liquid >= 0 ? '' : '−'}{fmt_inr(liquid)}
                    </p>
                  </div>
                  {fd_value > 0 && (
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <p className="text-sm text-gray-600">Fixed deposits</p>
                      <p className="text-sm font-semibold text-gray-800">{fmt_inr(fd_value)}</p>
                    </div>
                  )}
                  {rd_value > 0 && (
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <p className="text-sm text-gray-600">Recurring deposits</p>
                      <p className="text-sm font-semibold text-gray-800">{fmt_inr(rd_value)}</p>
                    </div>
                  )}
                  {inv_value > 0 && (
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <p className="text-sm text-gray-600">Investments</p>
                      <p className="text-sm font-semibold text-gray-800">{fmt_inr(inv_value)}</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Liabilities */}
              <div className="bg-white border border-gray-100 rounded-2xl overflow-hidden">
                <div className="px-4 py-3 bg-gray-50 flex items-center justify-between">
                  <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Liabilities</p>
                  <p className="text-sm font-bold text-red-600">{fmt_inr(total_liabilities)}</p>
                </div>
                <div className="divide-y divide-gray-50">
                  {loan_liability > 0 && (
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <p className="text-sm text-gray-600">Loans (remaining)</p>
                      <p className="text-sm font-semibold text-red-600">{fmt_inr(loan_liability)}</p>
                    </div>
                  )}
                  {cc_liability > 0 && (
                    <div className="flex items-center justify-between px-4 py-2.5">
                      <p className="text-sm text-gray-600">Credit cards</p>
                      <p className="text-sm font-semibold text-red-600">{fmt_inr(cc_liability)}</p>
                    </div>
                  )}
                  {total_liabilities === 0 && (
                    <div className="px-4 py-3">
                      <p className="text-xs text-gray-400">No liabilities.</p>
                    </div>
                  )}
                </div>
              </div>

              {nw_investments.filter(i => !i.deletedAt).length > 0 && (
                <div className="bg-white border border-gray-100 rounded-2xl overflow-hidden">
                  <div className="px-4 py-3 bg-gray-50">
                    <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Investment breakdown</p>
                  </div>
                  <div className="divide-y divide-gray-50">
                    {nw_investments.filter(i => !i.deletedAt).map(inv => {
                      const gain = parseFloat(inv.currentValue) - parseFloat(inv.invested)
                      const gain_pct = parseFloat(inv.invested) > 0
                        ? (gain / parseFloat(inv.invested)) * 100 : 0
                      return (
                        <div key={inv.id} className="flex items-center justify-between px-4 py-2.5">
                          <p className="text-sm text-gray-700">{inv.name}</p>
                          <div className="text-right">
                            <p className="text-sm font-semibold text-gray-800">{fmt_inr(parseFloat(inv.currentValue))}</p>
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

      {/* Forecast tab */}
      {active_tab === 'forecast' && (
        <div className="flex-1 overflow-y-auto">
          {loading ? (
            <div className="flex-1 flex items-center justify-center py-20">
              <div className="w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : (
            <div className="pb-6">

              {/* Current balance summary */}
              <div className="px-4 py-4 border-b border-gray-100">
                <p className="text-xs text-gray-400 mb-0.5">Current balance (all accounts)</p>
                <p className={`text-2xl font-bold ${total_balance >= 0 ? 'text-gray-900' : 'text-red-600'}`}>
                  {total_balance >= 0 ? '' : '−'}{fmt_inr(total_balance)}
                </p>
              </div>

              {/* Bar chart */}
              {summaries.length > 0 && (
                <div className="px-2 pt-4 pb-2">
                  <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide px-2 mb-3">12-month projection</p>
                  <ResponsiveContainer width="100%" height={200}>
                    <ComposedChart data={chart_data} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
                      <XAxis dataKey="month" tick={{ fontSize: 10 }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 10 }} tickFormatter={v => fmt_inr_compact(v)} axisLine={false} tickLine={false} width={48} />
                      <Tooltip
                        formatter={(value: number, name: string) => [fmt_inr(value), name]}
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
                    <div key={wi.id} className="flex items-center gap-1.5 bg-amber-50 border border-amber-200 rounded-full px-3 py-1">
                      <span className="text-xs text-amber-700">{wi.label} · {parseFloat(wi.amount) > 0 ? '+' : '−'}{fmt_inr(Math.abs(parseFloat(wi.amount)))}</span>
                      <button onClick={() => remove_what_if(wi.id)} className="text-amber-400 text-xs font-bold">×</button>
                    </div>
                  ))}
                </div>
              )}

              {/* What-if add form */}
              {show_what_if_form ? (
                <div className="mx-4 mb-3 bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-2">
                  <p className="text-xs font-semibold text-amber-700 uppercase tracking-wide">What-if scenario</p>
                  <input
                    type="text"
                    value={wi_label}
                    onChange={e => set_wi_label(e.target.value)}
                    placeholder="Description (e.g. New EMI)"
                    className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                    autoFocus
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      inputMode="decimal"
                      value={wi_amount}
                      onChange={e => set_wi_amount(e.target.value)}
                      placeholder="Amount (₹)"
                      className="flex-1 text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                    />
                    <select
                      value={wi_sign}
                      onChange={e => set_wi_sign(e.target.value as 'in' | 'out')}
                      className="text-sm border border-gray-200 rounded-lg px-2 py-2 bg-white focus:outline-none"
                    >
                      <option value="out">Outflow</option>
                      <option value="in">Inflow</option>
                    </select>
                  </div>
                  <input
                    type="month"
                    value={wi_month}
                    onChange={e => set_wi_month(e.target.value)}
                    className="w-full text-sm border border-gray-200 rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white"
                  />
                  <div className="flex gap-3">
                    <button onClick={add_what_if} className="text-sm font-semibold text-indigo-600">Add</button>
                    <button onClick={() => set_show_what_if_form(false)} className="text-sm text-gray-400">Cancel</button>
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
                <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Month by month</p>
                <div className="space-y-1">
                  {summaries.map(s => {
                    const is_expanded = expanded_month === s.year_month
                    const month_label = format(new Date(s.year_month + '-15'), 'MMMM yyyy')
                    return (
                      <div key={s.year_month} className={`rounded-xl overflow-hidden ${s.has_shortfall ? 'bg-red-50 border border-red-100' : 'bg-white border border-gray-100'}`}>
                        <button
                          onClick={() => set_expanded_month(is_expanded ? null : s.year_month)}
                          className="w-full px-4 py-3 text-left"
                        >
                          <div className="flex items-center justify-between">
                            <div>
                              <p className={`text-sm font-semibold ${s.has_shortfall ? 'text-red-700' : 'text-gray-800'}`}>
                                {month_label}
                              </p>
                              <p className="text-xs text-gray-400">
                                In {fmt_inr_compact(s.inflows)} · Out {fmt_inr_compact(s.outflows)}
                              </p>
                            </div>
                            <div className="text-right">
                              <p className={`text-sm font-bold ${s.closing >= 0 ? 'text-gray-800' : 'text-red-600'}`}>
                                {s.closing >= 0 ? '' : '−'}{fmt_inr(s.closing)}
                              </p>
                              <p className="text-xs text-gray-400">end balance</p>
                            </div>
                          </div>
                        </button>

                        {/* Expanded day-level items */}
                        {is_expanded && (
                          <div className="border-t border-gray-100 divide-y divide-gray-50">
                            {/* Opening balance row */}
                            <div className="flex items-center justify-between px-4 py-2.5 bg-gray-50">
                              <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide">Opening balance</p>
                              <p className="text-sm font-semibold text-gray-600">
                                {s.opening >= 0 ? '' : '−'}{fmt_inr(s.opening)}
                              </p>
                            </div>
                            {s.items.length === 0 && (
                              <div className="px-4 py-3">
                                <p className="text-xs text-gray-400">No scheduled items this month.</p>
                              </div>
                            )}
                            {s.items.map((item, idx) => {
                              const amount      = parseFloat(item.amount)
                              const is_income   = income_sources.some(src => src.id === item.source)
                              const edit_key    = `${item.source}:${s.year_month}`
                              const is_editing  = editing_override === edit_key
                              return (
                                <div key={idx} className="flex items-center justify-between px-4 py-2.5">
                                  <div className="flex-1 min-w-0">
                                    <p className="text-sm text-gray-700 truncate">{item.label}</p>
                                    <p className="text-xs text-gray-400">{format(new Date(item.date + 'T12:00:00'), 'd MMM')}{item.confidence === 'estimated' ? ' · est.' : ''}</p>
                                  </div>
                                  {is_editing ? (
                                    <div className="flex items-center gap-1.5 flex-shrink-0 ml-3">
                                      <input
                                        type="text"
                                        inputMode="decimal"
                                        value={override_input}
                                        onChange={e => set_override_input(e.target.value)}
                                        className="w-24 text-sm text-right border border-indigo-300 rounded-lg px-2 py-1 focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                                        className="text-xs text-gray-400 px-1 py-1"
                                      >
                                        ✕
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="flex items-center gap-2 flex-shrink-0 ml-3">
                                      <p className={`text-sm font-semibold ${amount >= 0 ? 'text-green-600' : 'text-red-600'}`}>
                                        {amount >= 0 ? '+' : '−'}{fmt_inr(Math.abs(amount))}
                                      </p>
                                      {is_income && (
                                        <button
                                          onClick={() => {
                                            set_override_input(Math.abs(amount).toFixed(0))
                                            set_editing_override(edit_key)
                                          }}
                                          className="text-gray-300 hover:text-gray-500 text-xs leading-none"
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
                    <p className="text-gray-400 text-sm">No forecast data yet.</p>
                    <p className="text-gray-400 text-xs mt-1">Add loans, FDs, RDs, or income sources in your profile.</p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
