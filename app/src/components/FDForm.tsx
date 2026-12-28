import { useState } from 'react'
import { format } from 'date-fns'
import { newRecord } from '../lib/db'
import { save_fd } from '../lib/money'
import { useSettings } from '../hooks/useSettings'
import type { FD, FdCompounding, FdPayoutOption } from '../lib/types'

interface FDFormProps {
  initial?: FD | null
  onSave: () => void
  onClose: () => void
  onDelete?: () => Promise<void>
}

type TenureMode = 'months' | 'days' | 'date'

const COMPOUNDING_LABELS: Record<FdCompounding, string> = {
  quarterly:  'Quarterly',
  monthly:    'Monthly',
  half_yearly: 'Half-yearly',
  annual:     'Annual',
  cumulative: 'Cumulative',
}

const PAYOUT_LABELS: Record<FdPayoutOption, string> = {
  at_maturity: 'At maturity',
  monthly:     'Monthly',
  quarterly:   'Quarterly',
}

function initial_tenure_mode(fd?: FD | null): TenureMode {
  if (!fd) return 'months'
  if (fd.maturityDate) return 'date'
  if (fd.tenureDays != null) return 'days'
  return 'months'
}

export function FDForm({ initial, onSave, onClose, onDelete }: FDFormProps) {
  const today_str = format(new Date(), 'yyyy-MM-dd')
  const is_edit = !!initial
  const settings = useSettings()

  const [name,         set_name]         = useState(initial?.name ?? '')
  const [bank,         set_bank]         = useState(initial?.bank ?? '')
  const [principal,    set_principal]    = useState(initial?.principal ?? '')
  const [rate,         set_rate]         = useState(initial?.interestRate ?? '')
  const [compounding,  set_compounding]  = useState<FdCompounding>(initial?.compounding ?? 'quarterly')
  const [payout,       set_payout]       = useState<FdPayoutOption>(initial?.payoutOption ?? 'at_maturity')
  const [start_date,   set_start_date]   = useState(initial?.startDate ?? today_str)
  const [tds_rate,     set_tds_rate]     = useState(initial?.tdsRate ?? '10')
  const [penalty,      set_penalty]      = useState(initial?.prematureWithdrawalPenalty ?? '1')
  const [auto_renew,   set_auto_renew]   = useState(initial?.autoRenew ?? false)

  const [tenure_mode,   set_tenure_mode]  = useState<TenureMode>(initial_tenure_mode(initial))
  const [tenure_months, set_tenure_months] = useState(String(initial?.tenureMonths ?? ''))
  const [tenure_days,   set_tenure_days]   = useState(String(initial?.tenureDays ?? ''))
  const [maturity_date, set_maturity_date] = useState(initial?.maturityDate ?? '')

  const [error,          set_error]          = useState('')
  const [saving,         set_saving]         = useState(false)
  const [deleting,       set_deleting]       = useState(false)
  const [confirm_delete, set_confirm_delete] = useState(false)
  const [notify_days_before, set_notify_days_before] = useState<number | null>(initial?.notifyDaysBefore ?? null)

  async function handle_save() {
    if (!name.trim()) { set_error('Name is required.'); return }
    if (!bank.trim()) { set_error('Bank is required.'); return }
    const p = parseFloat(principal)
    if (!p || p <= 0) { set_error('Enter a valid principal amount.'); return }
    if (!parseFloat(rate)) { set_error('Enter a valid interest rate.'); return }

    let tenure_m: number | null = null
    let tenure_d: number | null = null
    let mat_date: string | null = null
    if (tenure_mode === 'months') {
      const n = parseInt(tenure_months)
      if (!n || n <= 0) { set_error('Enter a valid tenure in months.'); return }
      tenure_m = n
    } else if (tenure_mode === 'days') {
      const d = parseInt(tenure_days)
      if (!d || d <= 0) { set_error('Enter a valid tenure in days.'); return }
      tenure_d = d
    } else {
      if (!maturity_date) { set_error('Select a maturity date.'); return }
      mat_date = maturity_date
    }

    set_error('')
    set_saving(true)
    try {
      const fields: Omit<FD, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'schemaVersion'> = {
        name:                       name.trim(),
        bank:                       bank.trim(),
        principal:                  String(p),
        interestRate:               rate,
        compounding,
        payoutOption:               payout,
        startDate:                  start_date,
        tenureMonths:               tenure_m,
        tenureDays:                 tenure_d,
        maturityDate:               mat_date,
        tdsRate:                    tds_rate || '10',
        prematureWithdrawalPenalty: penalty || '1',
        autoRenew:                  auto_renew,
        sourceAccountId:            null,
        payoutAccountId:            null,
        notifyDaysBefore:           notify_days_before,
      }
      const record: FD = initial
        ? { ...initial, ...fields, updatedAt: new Date().toISOString() }
        : newRecord<FD>(fields)
      await save_fd(record)
      onSave()
    } catch (e) {
      set_error(e instanceof Error ? e.message : 'Failed to save.')
      set_saving(false)
    }
  }

  async function handle_delete() {
    if (!confirm_delete) { set_confirm_delete(true); return }
    set_deleting(true)
    try {
      await onDelete!()
    } finally {
      set_deleting(false)
    }
  }

  const compounding_options: FdCompounding[] = ['quarterly', 'monthly', 'half_yearly', 'annual']
  const payout_options: FdPayoutOption[] = ['at_maturity', 'monthly', 'quarterly']

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-gray-900">
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-700">
        <button onClick={onClose} className="text-sm text-gray-500 dark:text-gray-400 font-medium">Cancel</button>
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">
          {is_edit ? 'Edit FD' : 'New FD'}
        </h2>
        <button
          onClick={handle_save}
          disabled={saving}
          className="text-sm text-indigo-600 font-semibold disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="p-4 space-y-5">

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">FD name</label>
            <input
              type="text"
              value={name}
              onChange={e => set_name(e.target.value)}
              placeholder="e.g. SBI FD 2026"
              autoFocus
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Bank</label>
            <input
              type="text"
              value={bank}
              onChange={e => set_bank(e.target.value)}
              placeholder="e.g. SBI"
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Principal ({settings.currencySymbol})</label>
            <input
              type="text"
              inputMode="decimal"
              value={principal}
              onChange={e => set_principal(e.target.value)}
              placeholder="e.g. 100000"
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Annual interest rate (%)</label>
            <input
              type="text"
              inputMode="decimal"
              value={rate}
              onChange={e => set_rate(e.target.value)}
              placeholder="e.g. 7.5"
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">Compounding</label>
            <div className="flex gap-2 flex-wrap">
              {compounding_options.map(c => (
                <button
                  key={c}
                  onClick={() => set_compounding(c)}
                  className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                    compounding === c ? 'bg-indigo-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                  }`}
                >
                  {COMPOUNDING_LABELS[c]}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">Payout</label>
            <div className="flex gap-2 flex-wrap">
              {payout_options.map(p => (
                <button
                  key={p}
                  onClick={() => set_payout(p)}
                  className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                    payout === p ? 'bg-indigo-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                  }`}
                >
                  {PAYOUT_LABELS[p]}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">Tenure specified as</label>
            <div className="flex gap-2">
              {(['months', 'days', 'date'] as TenureMode[]).map(m => (
                <button
                  key={m}
                  onClick={() => set_tenure_mode(m)}
                  className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                    tenure_mode === m ? 'bg-indigo-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                  }`}
                >
                  {m === 'months' ? 'Months' : m === 'days' ? 'Days' : 'Maturity date'}
                </button>
              ))}
            </div>
            <div className="mt-3">
              {tenure_mode === 'months' && (
                <input
                  type="number"
                  value={tenure_months}
                  onChange={e => set_tenure_months(e.target.value)}
                  placeholder="e.g. 12"
                  min="1"
                  className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              )}
              {tenure_mode === 'days' && (
                <input
                  type="number"
                  value={tenure_days}
                  onChange={e => set_tenure_days(e.target.value)}
                  placeholder="e.g. 390"
                  min="1"
                  className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              )}
              {tenure_mode === 'date' && (
                <input
                  type="date"
                  value={maturity_date}
                  onChange={e => set_maturity_date(e.target.value)}
                  className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              )}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Start date</label>
            <input
              type="date"
              value={start_date}
              onChange={e => set_start_date(e.target.value)}
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">TDS rate (%)</label>
              <input
                type="text"
                inputMode="decimal"
                value={tds_rate}
                onChange={e => set_tds_rate(e.target.value)}
                placeholder="10"
                className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Premature penalty (%)</label>
              <input
                type="text"
                inputMode="decimal"
                value={penalty}
                onChange={e => set_penalty(e.target.value)}
                placeholder="1"
                className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="flex items-center justify-between py-1">
            <span className="text-sm text-gray-700 dark:text-gray-300">Auto-renew at maturity</span>
            <button
              onClick={() => set_auto_renew(v => !v)}
              className={`w-11 h-6 rounded-full transition-colors ${auto_renew ? 'bg-indigo-600' : 'bg-gray-200 dark:bg-gray-600'} relative`}
            >
              <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${auto_renew ? 'translate-x-5' : 'translate-x-0.5'}`} />
            </button>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Notify me</label>
            <select
              value={notify_days_before === null ? 'off' : String(notify_days_before)}
              onChange={e => set_notify_days_before(e.target.value === 'off' ? null : parseInt(e.target.value))}
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="off">No reminder</option>
              <option value="0">Same day</option>
              <option value="1">1 day before</option>
              <option value="7">7 days before</option>
              <option value="15">15 days before</option>
            </select>
          </div>

          {error && <p className="text-sm text-red-500">{error}</p>}

          {is_edit && onDelete && (
            <button
              onClick={handle_delete}
              disabled={deleting}
              className="w-full py-2.5 text-sm font-medium text-red-600 border border-red-200 rounded-xl disabled:opacity-50"
            >
              {deleting ? 'Deleting…' : confirm_delete ? 'Tap again to confirm delete' : 'Delete FD'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
