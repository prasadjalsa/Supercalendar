import { useState } from 'react'
import { newRecord } from '../lib/db'
import { save_bill } from '../lib/money'
import { useSettings } from '../hooks/useSettings'
import type { Bill, BillCycle } from '../lib/types'

interface BillFormProps {
  initial?: Bill | null
  onSave: () => void
  onClose: () => void
  onDelete?: () => Promise<void>
}

export function BillForm({ initial, onSave, onClose, onDelete }: BillFormProps) {
  const is_edit = !!initial
  const settings = useSettings()

  const [name,              set_name]              = useState(initial?.name ?? '')
  const [amount,            set_amount]            = useState(initial?.amount ?? '')
  const [is_estimated,      set_is_estimated]      = useState(initial?.isEstimated ?? false)
  const [due_day,           set_due_day]           = useState(String(initial?.dueDay ?? 1))
  const [due_month,         set_due_month]         = useState(initial?.dueMonth ?? 1)
  const [cycle,             set_cycle]             = useState<BillCycle>(initial?.cycle ?? 'monthly')
  const [custom_days,       set_custom_days]       = useState(String(initial?.customDays ?? 30))
  const [custom_start_date, set_custom_start_date] = useState(initial?.customStartDate ?? '')
  const [auto_debit,          set_auto_debit]          = useState(initial?.autoDebit ?? false)
  const [notify_days_before,  set_notify_days_before]  = useState<number | null>(initial?.notifyDaysBefore ?? null)

  const [error,          set_error]          = useState('')
  const [saving,         set_saving]         = useState(false)
  const [deleting,       set_deleting]       = useState(false)
  const [confirm_delete, set_confirm_delete] = useState(false)

  async function handle_save() {
    if (!name.trim()) { set_error('Name is required.'); return }
    const amt = parseFloat(amount)
    if (!amt || amt <= 0) { set_error('Enter a valid amount.'); return }

    if (cycle === 'one_time') {
      if (!custom_start_date) { set_error('Due date is required for a one-time bill.'); return }
    } else if (cycle === 'custom') {
      const days = parseInt(custom_days)
      if (!days || days < 1) { set_error('Repeat interval must be at least 1 day.'); return }
      if (!custom_start_date) { set_error('Start date is required for custom cycle.'); return }
    } else {
      const day = parseInt(due_day)
      if (!day || day < 1 || day > 28) { set_error('Due day must be between 1 and 28.'); return }
      if (cycle !== 'monthly' && (!due_month || due_month < 1 || due_month > 12)) {
        set_error('Select a due month for this cycle.'); return
      }
    }

    set_error('')
    set_saving(true)
    try {
      type Fields = Omit<Bill, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'schemaVersion'>
      const fields: Fields = {
        name:             name.trim(),
        amount:           String(amt),
        isEstimated:      is_estimated,
        dueDay:           (cycle === 'custom' || cycle === 'one_time') ? null : parseInt(due_day),
        dueMonth:         (cycle === 'monthly' || cycle === 'custom' || cycle === 'one_time') ? null : due_month,
        cycle,
        customDays:       cycle === 'custom' ? parseInt(custom_days) : null,
        customStartDate:  (cycle === 'custom' || cycle === 'one_time') ? custom_start_date : null,
        rruleString:      null,
        accountId:        initial?.accountId ?? '',
        autoDebit:        auto_debit,
        monthlyStatus:    initial?.monthlyStatus ?? [],
        notifyDaysBefore: notify_days_before,
      }
      const record: Bill = initial
        ? { ...initial, ...fields, updatedAt: new Date().toISOString() }
        : newRecord<Bill>(fields)
      await save_bill(record)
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

  const cycle_labels: Record<BillCycle, string> = {
    monthly: 'Monthly', quarterly: 'Quarterly', half_yearly: 'Half-yearly',
    yearly: 'Yearly', custom: 'Custom', one_time: 'One-time',
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-gray-900">
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-700">
        <button onClick={onClose} className="text-sm text-gray-500 dark:text-gray-400 font-medium">Cancel</button>
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">
          {is_edit ? 'Edit bill' : 'New bill'}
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
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Bill name</label>
            <input
              type="text"
              value={name}
              onChange={e => set_name(e.target.value)}
              placeholder="e.g. Electricity"
              autoFocus
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">
              Amount ({settings.currencySymbol})
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={e => set_amount(e.target.value)}
              placeholder="e.g. 2000"
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">Billing cycle</label>
            <select
              value={cycle}
              onChange={e => set_cycle(e.target.value as BillCycle)}
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {(Object.keys(cycle_labels) as BillCycle[]).map(c => (
                <option key={c} value={c}>{cycle_labels[c]}</option>
              ))}
            </select>
          </div>

          {cycle === 'one_time' ? (
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Due date</label>
              <input
                type="date"
                value={custom_start_date}
                onChange={e => set_custom_start_date(e.target.value)}
                className="w-full text-base bg-white text-gray-900 border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          ) : cycle === 'custom' ? (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Repeat every (days)</label>
                <input
                  type="number"
                  value={custom_days}
                  onChange={e => set_custom_days(e.target.value)}
                  min="1"
                  className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">First due date</label>
                <input
                  type="date"
                  value={custom_start_date}
                  onChange={e => set_custom_start_date(e.target.value)}
                  className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          ) : (
            <div className={`grid gap-4 ${cycle === 'monthly' ? 'grid-cols-1' : 'grid-cols-2'}`}>
              {cycle !== 'monthly' && (
                <div>
                  <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Due month</label>
                  <select
                    value={due_month}
                    onChange={e => set_due_month(Number(e.target.value))}
                    className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'].map((m, i) => (
                      <option key={i + 1} value={i + 1}>{m}</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Due day (1–28)</label>
                <input
                  type="number"
                  value={due_day}
                  onChange={e => set_due_day(e.target.value)}
                  min="1"
                  max="28"
                  className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          )}

          <div className="flex items-center justify-between bg-gray-50 dark:bg-gray-800 rounded-xl px-4 py-3">
            <div>
              <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Estimated amount</p>
              <p className="text-xs text-gray-400 dark:text-gray-500">Amount varies from time to time</p>
            </div>
            <button
              onClick={() => set_is_estimated(v => !v)}
              className={`w-11 h-6 rounded-full transition-colors relative ${is_estimated ? 'bg-indigo-600' : 'bg-gray-300 dark:bg-gray-600'}`}
            >
              <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${is_estimated ? 'translate-x-5' : 'translate-x-0.5'}`} />
            </button>
          </div>

          <div className="flex items-center justify-between bg-gray-50 dark:bg-gray-800 rounded-xl px-4 py-3">
            <div>
              <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Auto-debit</p>
              <p className="text-xs text-gray-400 dark:text-gray-500">Debited automatically from account</p>
            </div>
            <button
              onClick={() => set_auto_debit(v => !v)}
              className={`w-11 h-6 rounded-full transition-colors relative ${auto_debit ? 'bg-indigo-600' : 'bg-gray-300 dark:bg-gray-600'}`}
            >
              <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${auto_debit ? 'translate-x-5' : 'translate-x-0.5'}`} />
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
              {deleting ? 'Deleting…' : confirm_delete ? 'Tap again to confirm delete' : 'Delete bill'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
