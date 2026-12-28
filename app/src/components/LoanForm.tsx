import { useState, useEffect } from 'react'
import { format } from 'date-fns'
import { newRecord } from '../lib/db'
import { save_loan, list_accounts } from '../lib/money'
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

  const [name,              set_name]              = useState(initial?.name ?? '')
  const [lender,            set_lender]            = useState(initial?.lender ?? '')
  const [principal,         set_principal]         = useState(initial?.principal ?? '')
  const [pending_principal, set_pending_principal] = useState(initial?.pendingPrincipal ?? '')
  const [emi_amount,        set_emi_amount]        = useState(initial?.emiAmount ?? '')
  const [emi_day,           set_emi_day]           = useState(String(initial?.emiDay ?? 1))
  const [start_date,        set_start_date]        = useState(initial?.startDate ?? today_str)
  const [account_id,        set_account_id]        = useState(initial?.payingAccountId ?? '')
  const [accounts,          set_accounts]          = useState<(Account | CreditCard)[]>([])

  const [error,          set_error]          = useState('')
  const [saving,         set_saving]         = useState(false)
  const [deleting,       set_deleting]       = useState(false)
  const [confirm_delete, set_confirm_delete] = useState(false)
  const [notify_days_before, set_notify_days_before] = useState<number | null>(initial?.notifyDaysBefore ?? null)

  useEffect(() => {
    list_accounts().then(accs => set_accounts(accs.filter(a => !a.deletedAt))).catch(() => undefined)
  }, [])

  async function handle_save() {
    if (!name.trim()) { set_error('Name is required.'); return }
    if (!lender.trim()) { set_error('Lender is required.'); return }
    const p = parseFloat(principal)
    if (!p || p <= 0) { set_error('Enter a valid principal amount.'); return }
    const emi = parseFloat(emi_amount)
    if (!emi || emi <= 0) { set_error('Enter a valid EMI amount.'); return }
    const day = Math.max(1, Math.min(28, parseInt(emi_day) || 1))
    set_error('')
    set_saving(true)
    try {
      const fields: Omit<Loan, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'schemaVersion'> = {
        name:              name.trim(),
        lender:            lender.trim(),
        principal:         String(p),
        pendingPrincipal:  pending_principal ? String(parseFloat(pending_principal)) : null,
        interestRate:      initial?.interestRate ?? '0',
        rateType:          initial?.rateType ?? 'fixed',
        tenureMonths:      0,
        emiAmount:         String(emi),
        emiDay:            day,
        startDate:         start_date,
        payingAccountId:   account_id || null,
        prepayments:       initial?.prepayments ?? [],
        rateChanges:       initial?.rateChanges ?? [],
        emiHolidays:       initial?.emiHolidays ?? [],
        lastEmiDateOverride: null,
        notifyDaysBefore:    notify_days_before,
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
    try { await onDelete!() } finally { set_deleting(false) }
  }

  const pct_repaid = (() => {
    const p = parseFloat(principal)
    const pp = parseFloat(pending_principal)
    if (!p || !pp || isNaN(pp) || pp > p) return null
    return Math.round((1 - pp / p) * 100)
  })()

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
              className="w-full text-base bg-white text-gray-900 border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Lender</label>
            <input
              type="text"
              value={lender}
              onChange={e => set_lender(e.target.value)}
              placeholder="e.g. SBI"
              className="w-full text-base bg-white text-gray-900 border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Principal ({settings.currencySymbol})</label>
              <input
                type="text"
                inputMode="decimal"
                value={principal}
                onChange={e => set_principal(e.target.value)}
                placeholder="e.g. 5000000"
                className="w-full text-base bg-white text-gray-900 border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Pending ({settings.currencySymbol})</label>
              <input
                type="text"
                inputMode="decimal"
                value={pending_principal}
                onChange={e => set_pending_principal(e.target.value)}
                placeholder="Outstanding"
                className="w-full text-base bg-white text-gray-900 border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {pct_repaid !== null && (
            <div className="bg-indigo-50 dark:bg-indigo-900/30 rounded-xl px-4 py-3">
              <p className="text-sm font-semibold text-indigo-900 dark:text-indigo-200">
                {pct_repaid}% repaid
              </p>
              <p className="text-xs text-indigo-500 dark:text-indigo-400 mt-0.5">
                {settings.currencySymbol}{(parseFloat(principal) - parseFloat(pending_principal)).toLocaleString('en-IN', { maximumFractionDigits: 0 })} paid so far
              </p>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Monthly EMI ({settings.currencySymbol})</label>
              <input
                type="text"
                inputMode="decimal"
                value={emi_amount}
                onChange={e => set_emi_amount(e.target.value)}
                placeholder="e.g. 45000"
                className="w-full text-base bg-white text-gray-900 border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                className="w-full text-base bg-white text-gray-900 border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Loan start date</label>
            <input
              type="date"
              value={start_date}
              onChange={e => set_start_date(e.target.value)}
              className="w-full text-base bg-white text-gray-900 border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {accounts.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Paying account — optional</label>
              <select
                value={account_id}
                onChange={e => set_account_id(e.target.value)}
                className="w-full text-base bg-white text-gray-900 border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">None</option>
                {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
          )}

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
              {deleting ? 'Deleting…' : confirm_delete ? 'Tap again to confirm delete' : 'Delete loan'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
