import { useState, useEffect } from 'react'
import { format } from 'date-fns'
import Decimal from 'decimal.js'
import { newRecord } from '../lib/db'
import { save_loan, list_accounts } from '../lib/money'
import { loan_emi } from '../lib/finance'
import { useSettings } from '../hooks/useSettings'
import type { Loan, Account, CreditCard } from '../lib/types'

interface LoanFormProps {
  initial?: Loan | null
  onSave: () => void
  onClose: () => void
  onDelete?: () => Promise<void>
}

export function LoanForm({ initial, onSave, onClose, onDelete }: LoanFormProps) {
  const today_str = format(new Date(), 'yyyy-MM-dd')
  const is_edit = !!initial
  const settings = useSettings()

  const [name,         set_name]         = useState(initial?.name ?? '')
  const [lender,       set_lender]       = useState(initial?.lender ?? '')
  const [principal,    set_principal]    = useState(initial?.principal ?? '')
  const [rate,         set_rate]         = useState(initial?.interestRate ?? '')
  const [rate_type,    set_rate_type]    = useState<'fixed' | 'floating'>(initial?.rateType ?? 'fixed')
  const [tenure,       set_tenure]       = useState(String(initial?.tenureMonths ?? ''))
  const [emi_day,          set_emi_day]          = useState(String(initial?.emiDay ?? 1))
  const [start_date,       set_start_date]       = useState(initial?.startDate ?? today_str)
  const [last_emi_override, set_last_emi_override] = useState(initial?.lastEmiDateOverride ?? '')

  // Detect whether the stored emiAmount was previously customised
  const [emi_mode, set_emi_mode] = useState<'calculated' | 'custom'>(() => {
    if (!initial) return 'calculated'
    try {
      const calc = loan_emi(
        new Decimal(initial.principal),
        new Decimal(initial.interestRate).div(1200),
        initial.tenureMonths,
      )
      return Math.abs(calc.toNumber() - parseFloat(initial.emiAmount)) > 1 ? 'custom' : 'calculated'
    } catch { return 'calculated' }
  })
  const [custom_emi, set_custom_emi] = useState(initial?.emiAmount ?? '')

  const [error,          set_error]          = useState('')
  const [saving,         set_saving]         = useState(false)
  const [deleting,       set_deleting]       = useState(false)
  const [confirm_delete, set_confirm_delete] = useState(false)
  const [account_id,     set_account_id]     = useState(initial?.payingAccountId ?? '')
  const [accounts,       set_accounts]       = useState<(Account | CreditCard)[]>([])

  useEffect(() => {
    list_accounts().then(accs => set_accounts(accs.filter(a => !a.deletedAt))).catch(() => undefined)
  }, [])

  // Preview computed EMI
  const preview_emi = (() => {
    const p = parseFloat(principal)
    const r = parseFloat(rate)
    const n = parseInt(tenure)
    if (!p || !r || !n || p <= 0 || r <= 0 || n <= 0) return null
    try {
      return loan_emi(new Decimal(p), new Decimal(r).div(1200), n).toFixed(0)
    } catch {
      return null
    }
  })()

  async function handle_save() {
    if (!name.trim()) { set_error('Name is required.'); return }
    if (!lender.trim()) { set_error('Lender is required.'); return }
    const p = parseFloat(principal)
    const r = parseFloat(rate)
    const n = parseInt(tenure)
    if (!p || p <= 0) { set_error('Enter a valid principal amount.'); return }
    if (!r || r <= 0) { set_error('Enter a valid interest rate.'); return }
    if (!n || n <= 0) { set_error('Enter a valid tenure.'); return }
    if (emi_mode === 'custom') {
      const cv = parseFloat(custom_emi)
      if (!cv || cv <= 0) { set_error('Enter a valid custom EMI amount.'); return }
    }
    set_error('')
    set_saving(true)
    try {
      const emi_amount = emi_mode === 'custom'
        ? parseFloat(custom_emi).toFixed(2)
        : loan_emi(new Decimal(p), new Decimal(r).div(1200), n).toFixed(2)
      const fields: Omit<Loan, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'schemaVersion'> = {
        name:          name.trim(),
        lender:        lender.trim(),
        principal:     String(p),
        interestRate:  String(r),
        rateType:      rate_type,
        tenureMonths:  n,
        emiAmount:     emi_amount,
        emiDay:        Math.max(1, Math.min(28, parseInt(emi_day) || 1)),
        startDate:     start_date,
        payingAccountId: account_id || null,
        prepayments:   initial?.prepayments ?? [],
        rateChanges:   initial?.rateChanges ?? [],
        emiHolidays:   initial?.emiHolidays ?? [],
        lastEmiDateOverride: last_emi_override || null,
      }
      const record: Loan = initial
        ? { ...initial, ...fields, updatedAt: new Date().toISOString() }
        : newRecord<Loan>(fields)
      await save_loan(record)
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

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-gray-900">
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-700">
        <button onClick={onClose} className="text-sm text-gray-500 dark:text-gray-400 font-medium">Cancel</button>
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">
          {is_edit ? 'Edit loan' : 'New loan'}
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
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Loan name</label>
            <input
              type="text"
              value={name}
              onChange={e => set_name(e.target.value)}
              placeholder="e.g. Home loan"
              autoFocus
              className="w-full text-base border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Lender</label>
            <input
              type="text"
              value={lender}
              onChange={e => set_lender(e.target.value)}
              placeholder="e.g. SBI"
              className="w-full text-base border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Principal ({settings.currencySymbol})</label>
            <input
              type="text"
              inputMode="decimal"
              value={principal}
              onChange={e => set_principal(e.target.value)}
              placeholder="e.g. 5000000"
              className="w-full text-base border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Annual interest rate (%)</label>
            <input
              type="text"
              inputMode="decimal"
              value={rate}
              onChange={e => set_rate(e.target.value)}
              placeholder="e.g. 8.5"
              className="w-full text-base border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">Rate type</label>
            <div className="flex gap-2">
              {(['fixed', 'floating'] as const).map(t => (
                <button
                  key={t}
                  onClick={() => set_rate_type(t)}
                  className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                    rate_type === t ? 'bg-indigo-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                  }`}
                >
                  {t === 'fixed' ? 'Fixed' : 'Floating'}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Tenure (months)</label>
              <input
                type="number"
                value={tenure}
                onChange={e => set_tenure(e.target.value)}
                min="1"
                placeholder="e.g. 240"
                className="w-full text-base border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">EMI day (1–28)</label>
              <input
                type="number"
                value={emi_day}
                onChange={e => set_emi_day(e.target.value)}
                min="1"
                max="28"
                className="w-full text-base border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Loan start date</label>
            <input
              type="date"
              value={start_date}
              onChange={e => set_start_date(e.target.value)}
              className="w-full text-base border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Last EMI date (optional override)</label>
            <input
              type="date"
              value={last_emi_override}
              onChange={e => set_last_emi_override(e.target.value)}
              className="w-full text-base border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">Leave blank to compute from start date + tenure. Set this if the actual final EMI date differs.</p>
          </div>

          {preview_emi && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-medium text-gray-500 dark:text-gray-400">EMI amount</label>
                <div className="flex gap-1">
                  {(['calculated', 'custom'] as const).map(m => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        if (m === 'custom' && !custom_emi) set_custom_emi(preview_emi)
                        set_emi_mode(m)
                      }}
                      className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                        emi_mode === m
                          ? 'bg-indigo-600 text-white'
                          : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                      }`}
                    >
                      {m === 'calculated' ? 'Calculated' : 'Custom'}
                    </button>
                  ))}
                </div>
              </div>

              {emi_mode === 'calculated' ? (
                <div className="bg-indigo-50 dark:bg-indigo-900/30 rounded-xl px-4 py-3">
                  <p className="text-lg font-semibold text-indigo-900 dark:text-indigo-200">
                    {`${settings.currencySymbol}${parseInt(preview_emi).toLocaleString('en-IN')}`} / month
                  </p>
                  <p className="text-xs text-indigo-500 dark:text-indigo-400 mt-0.5">From formula — tap Custom to override</p>
                </div>
              ) : (
                <div>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={custom_emi}
                    onChange={e => set_custom_emi(e.target.value)}
                    placeholder={preview_emi}
                    className="w-full text-base border border-amber-300 dark:border-amber-600 dark:bg-gray-800 dark:text-white rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                  <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                    Formula gives {`${settings.currencySymbol}${parseInt(preview_emi).toLocaleString('en-IN')}`} — enter your actual EMI
                  </p>
                </div>
              )}
            </div>
          )}

          {accounts.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Paying account — optional</label>
              <select
                value={account_id}
                onChange={e => set_account_id(e.target.value)}
                className="w-full text-base border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">None</option>
                {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
          )}

          {error && <p className="text-sm text-red-500">{error}</p>}

          {is_edit && onDelete && (
            <button
              onClick={handle_delete}
              disabled={deleting}
              className="w-full py-2.5 text-sm font-medium text-red-600 border border-red-200 rounded-xl disabled:opacity-50"
            >
              {deleting ? 'Deleting…' : confirm_delete ? 'Tap again to confirm delete' : 'Delete loan'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
