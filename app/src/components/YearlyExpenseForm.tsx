import { useState, useEffect } from 'react'
import { newRecord } from '../lib/db'
import { save_yearly_expense, list_accounts } from '../lib/money'
import { useSettings } from '../hooks/useSettings'
import type { YearlyExpense, Account, CreditCard } from '../lib/types'

interface YearlyExpenseFormProps {
  initial?: YearlyExpense | null
  onSave: () => void
  onClose: () => void
  onDelete?: () => Promise<void>
}

const MONTH_NAMES = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']

export function YearlyExpenseForm({ initial, onSave, onClose, onDelete }: YearlyExpenseFormProps) {
  const is_edit = !!initial
  const settings = useSettings()

  const init_mm = initial?.dueDate ? parseInt(initial.dueDate.split('-')[0]) : 1
  const init_dd = initial?.dueDate ? parseInt(initial.dueDate.split('-')[1]) : 1

  const [name,       set_name]       = useState(initial?.name ?? '')
  const [amount,     set_amount]     = useState(initial?.amount ?? '')
  const [due_month,  set_due_month]  = useState(init_mm)
  const [due_day,    set_due_day]    = useState(String(init_dd))
  const [account_id, set_account_id] = useState(initial?.accountId ?? '')
  const [accounts,   set_accounts]   = useState<(Account | CreditCard)[]>([])

  useEffect(() => {
    list_accounts().then(set_accounts).catch(() => undefined)
  }, [])

  const monthly_set_aside = amount ? (parseFloat(amount) / 12).toFixed(0) : ''

  const [error,          set_error]          = useState('')
  const [saving,         set_saving]         = useState(false)
  const [deleting,       set_deleting]       = useState(false)
  const [confirm_delete, set_confirm_delete] = useState(false)

  async function handle_save() {
    if (!name.trim()) { set_error('Name is required.'); return }
    const amt = parseFloat(amount)
    if (!amt || amt <= 0) { set_error('Enter a valid amount.'); return }
    const day = parseInt(due_day)
    if (!day || day < 1 || day > 28) { set_error('Due day must be between 1 and 28.'); return }
    set_error('')
    set_saving(true)
    try {
      const mm = String(due_month).padStart(2, '0')
      const dd = String(day).padStart(2, '0')
      type Fields = Omit<YearlyExpense, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'schemaVersion'>
      const fields: Fields = {
        name:             name.trim(),
        amount:           String(amt),
        dueDate:          `${mm}-${dd}`,
        setAsideMonthly:  monthly_set_aside,
        accountId:        account_id || null,
      }
      const record: YearlyExpense = initial
        ? { ...initial, ...fields, updatedAt: new Date().toISOString() }
        : newRecord<YearlyExpense>(fields)
      await save_yearly_expense(record)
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

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-gray-900">
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-700">
        <button onClick={onClose} className="text-sm text-gray-500 dark:text-gray-400 font-medium">Cancel</button>
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">
          {is_edit ? 'Edit yearly expense' : 'New yearly expense'}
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
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Expense name</label>
            <input
              type="text"
              value={name}
              onChange={e => set_name(e.target.value)}
              placeholder="e.g. Car insurance renewal"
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
              placeholder="e.g. 8000"
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {monthly_set_aside && (
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                Set aside {settings.currencySymbol}{monthly_set_aside}/month to cover this
              </p>
            )}
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Due month</label>
              <select
                value={due_month}
                onChange={e => set_due_month(Number(e.target.value))}
                className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {MONTH_NAMES.map((m, i) => (
                  <option key={i + 1} value={i + 1}>{m}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Due day (1–28)</label>
              <input
                type="number"
                value={due_day}
                onChange={e => set_due_day(e.target.value)}
                min="1"
                max="28"
                className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {accounts.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">
                Account — optional
              </label>
              <select
                value={account_id}
                onChange={e => set_account_id(e.target.value)}
                className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">None</option>
                {accounts.filter(a => !a.deletedAt).map(a => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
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
              {deleting ? 'Deleting…' : confirm_delete ? 'Tap again to confirm delete' : 'Delete yearly expense'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
