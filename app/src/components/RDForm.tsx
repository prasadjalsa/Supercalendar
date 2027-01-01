import { useState, useEffect } from 'react'
import { format, addMonths, getDaysInMonth, setDate } from 'date-fns'
import { newRecord } from '../lib/db'
import { save_rd, list_accounts } from '../lib/money'
import { useSettings } from '../hooks/useSettings'
import type { RD, RdInstallment, Account, CreditCard } from '../lib/types'

interface RDFormProps {
  initial?: RD | null
  onSave: () => void
  onClose: () => void
  onDelete?: () => Promise<void>
}

export function RDForm({ initial, onSave, onClose, onDelete }: RDFormProps) {
  const today_str = format(new Date(), 'yyyy-MM-dd')
  const is_edit = !!initial
  const settings = useSettings()

  const [name,         set_name]        = useState(initial?.name ?? '')
  const [bank,         set_bank]        = useState(initial?.bank ?? '')
  const [installment,  set_installment] = useState(initial?.monthlyInstallment ?? '')
  const [rate,         set_rate]        = useState(initial?.interestRate ?? '')
  const [tenure,       set_tenure]      = useState(String(initial?.tenureMonths ?? ''))
  const [debit_day,    set_debit_day]   = useState(String(initial?.debitDay ?? 1))
  const [start_date,   set_start_date]  = useState(initial?.startDate ?? today_str)
  const [penalty_rate, set_penalty_rate] = useState(initial?.penaltyRate ?? '2')

  const [error,          set_error]          = useState('')
  const [saving,         set_saving]         = useState(false)
  const [deleting,       set_deleting]       = useState(false)
  const [confirm_delete, set_confirm_delete] = useState(false)
  const [account_id,         set_account_id]         = useState(initial?.debitAccountId ?? '')
  const [accounts,           set_accounts]           = useState<(Account | CreditCard)[]>([])
  const [paid_count,         set_paid_count]         = useState(() =>
    initial?.installments.filter(i => i.status === 'paid').length ?? 0
  )
  const [notify_days_before, set_notify_days_before] = useState<number | null>(initial?.notifyDaysBefore ?? null)

  useEffect(() => {
    list_accounts().then(accs => set_accounts(accs.filter(a => !a.deletedAt))).catch(() => undefined)
  }, [])

  async function handle_save() {
    if (!name.trim()) { set_error('Name is required.'); return }
    if (!bank.trim()) { set_error('Bank is required.'); return }
    const amount = parseFloat(installment)
    if (!amount || amount <= 0) { set_error('Enter a valid monthly installment.'); return }
    if (!parseFloat(rate)) { set_error('Enter a valid interest rate.'); return }
    const n = parseInt(tenure)
    if (!n || n <= 0) { set_error('Enter a valid tenure in months.'); return }
    const day = Math.max(1, Math.min(28, parseInt(debit_day) || 1))
    set_error('')
    set_saving(true)
    try {
      // Preserve existing installments when editing; generate fresh ones for new RD
      let installments: RdInstallment[]
      if (initial) {
        const sorted = [...initial.installments].sort((a, b) => a.date.localeCompare(b.date))
        installments = sorted.map((inst, idx) => {
          const is_paid = idx < paid_count
          if (is_paid) return { ...inst, status: 'paid' as const }
          // Recalculate date with (potentially changed) debitDay — keep same year-month
          const [yr, mo] = inst.date.split('-').map(Number)
          const month_date = new Date(yr, mo - 1, 1)
          const actual_day = Math.min(day, getDaysInMonth(month_date))
          return {
            ...inst,
            date:   format(setDate(month_date, actual_day), 'yyyy-MM-dd'),
            status: 'scheduled' as const,
          }
        })
      } else {
        const start = new Date(start_date)
        installments = Array.from({ length: n }, (_, i) => {
          const month_date = addMonths(start, i + 1)
          const max_day = getDaysInMonth(month_date)
          const actual_day = Math.min(day, max_day)
          return {
            date:          setDate(month_date, actual_day).toISOString().slice(0, 10),
            status:        'scheduled' as const,
            shiftedToDate: null,
            penaltyApplied: false,
          }
        })
      }

      const fields: Omit<RD, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'schemaVersion'> = {
        name:              name.trim(),
        bank:              bank.trim(),
        monthlyInstallment: String(amount),
        interestRate:      rate,
        startDate:         start_date,
        tenureMonths:      n,
        debitDay:          day,
        debitAccountId:    account_id || null,
        debitShiftRule:    'none',
        installments,
        penaltyRate:       penalty_rate || '2',
        notifyDaysBefore:  notify_days_before,
      }
      const record: RD = initial
        ? { ...initial, ...fields, updatedAt: new Date().toISOString() }
        : newRecord<RD>(fields)
      await save_rd(record)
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
          {is_edit ? 'Edit RD' : 'New RD'}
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
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">RD name</label>
            <input
              type="text"
              value={name}
              onChange={e => set_name(e.target.value)}
              placeholder="e.g. Post Office RD"
              autoFocus
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Bank / institution</label>
            <input
              type="text"
              value={bank}
              onChange={e => set_bank(e.target.value)}
              placeholder="e.g. Post Office"
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Monthly installment ({settings.currencySymbol})</label>
            <input
              type="text"
              inputMode="decimal"
              value={installment}
              onChange={e => set_installment(e.target.value)}
              placeholder="e.g. 5000"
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
              placeholder="e.g. 7.0"
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Tenure (months)</label>
              <input
                type="number"
                value={tenure}
                onChange={e => set_tenure(e.target.value)}
                min="1"
                placeholder="e.g. 12"
                className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Debit day (1–28)</label>
              <input
                type="number"
                value={debit_day}
                onChange={e => set_debit_day(e.target.value)}
                min="1"
                max="28"
                className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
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

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Penalty rate per miss (%)</label>
            <input
              type="text"
              inputMode="decimal"
              value={penalty_rate}
              onChange={e => set_penalty_rate(e.target.value)}
              placeholder="2"
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {!is_edit && parseInt(tenure) > 0 && parseFloat(installment) > 0 && (
            <p className="text-xs text-gray-400 dark:text-gray-500">
              {parseInt(tenure)} installment dates will be generated automatically.
            </p>
          )}

          {is_edit && initial && initial.installments.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">
                Installments paid so far
              </label>
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => set_paid_count(c => Math.max(0, c - 1))}
                  disabled={paid_count === 0}
                  className="w-10 h-10 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 text-lg font-semibold flex items-center justify-center disabled:opacity-30"
                >
                  −
                </button>
                <div className="flex-1 text-center">
                  <span className="text-2xl font-bold text-gray-900 dark:text-white">{paid_count}</span>
                  <span className="text-sm text-gray-400 dark:text-gray-500"> / {initial.installments.length}</span>
                </div>
                <button
                  type="button"
                  onClick={() => set_paid_count(c => Math.min(initial.installments.length, c + 1))}
                  disabled={paid_count === initial.installments.length}
                  className="w-10 h-10 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 text-lg font-semibold flex items-center justify-center disabled:opacity-30"
                >
                  +
                </button>
              </div>
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-1 text-center">
                First {paid_count} installment{paid_count !== 1 ? 's' : ''} will be marked paid
              </p>
            </div>
          )}

          {accounts.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Debit account — optional</label>
              <select
                value={account_id}
                onChange={e => set_account_id(e.target.value)}
                className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
              {deleting ? 'Deleting…' : confirm_delete ? 'Tap again to confirm delete' : 'Delete RD'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
