import { useState } from 'react'
import { newRecord } from '../lib/db'
import { save_subscription, list_accounts } from '../lib/money'
import { useSettings } from '../hooks/useSettings'
import { useEffect } from 'react'
import type { Subscription, SubscriptionCycle, Account, CreditCard } from '../lib/types'

interface SubscriptionFormProps {
  initial?: Subscription | null
  onSave: () => void
  onClose: () => void
  onDelete?: () => Promise<void>
}

const CYCLE_LABELS: Record<SubscriptionCycle, string> = {
  weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly', annual: 'Annual',
}

export function SubscriptionForm({ initial, onSave, onClose, onDelete }: SubscriptionFormProps) {
  const is_edit = !!initial
  const settings = useSettings()

  const [name,         set_name]         = useState(initial?.name ?? '')
  const [amount,       set_amount]       = useState(initial?.amount ?? '')
  const [renewal_date, set_renewal_date] = useState(initial?.renewalDate ?? '')
  const [cycle,        set_cycle]        = useState<SubscriptionCycle>(initial?.cycle ?? 'monthly')
  const [account_id,   set_account_id]   = useState(initial?.accountId ?? '')
  const [accounts,     set_accounts]     = useState<(Account | CreditCard)[]>([])

  const [error,          set_error]          = useState('')
  const [saving,         set_saving]         = useState(false)
  const [deleting,       set_deleting]       = useState(false)
  const [confirm_delete, set_confirm_delete] = useState(false)
  const [notify_days_before, set_notify_days_before] = useState<number | null>(initial?.notifyDaysBefore ?? null)

  useEffect(() => {
    list_accounts().then(set_accounts).catch(() => undefined)
  }, [])

  async function handle_save() {
    if (!name.trim()) { set_error('Name is required.'); return }
    const amt = parseFloat(amount)
    if (!amt || amt <= 0) { set_error('Enter a valid amount.'); return }
    if (!renewal_date) { set_error('Next renewal date is required.'); return }
    set_error('')
    set_saving(true)
    try {
      type Fields = Omit<Subscription, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'schemaVersion'>
      const fields: Fields = {
        name:        name.trim(),
        amount:      String(amt),
        renewalDate: renewal_date,
        cycle,
        accountId:        account_id || null,
        notifyDaysBefore: notify_days_before,
      }
      const record: Subscription = initial
        ? { ...initial, ...fields, updatedAt: new Date().toISOString() }
        : newRecord<Subscription>(fields)
      await save_subscription(record)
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
          {is_edit ? 'Edit subscription' : 'New subscription'}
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
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Service name</label>
            <input
              type="text"
              value={name}
              onChange={e => set_name(e.target.value)}
              placeholder="e.g. Netflix"
              autoFocus
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">
                Amount ({settings.currencySymbol})
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={amount}
                onChange={e => set_amount(e.target.value)}
                placeholder="e.g. 649"
                className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Cycle</label>
              <select
                value={cycle}
                onChange={e => set_cycle(e.target.value as SubscriptionCycle)}
                className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {(Object.keys(CYCLE_LABELS) as SubscriptionCycle[]).map(c => (
                  <option key={c} value={c}>{CYCLE_LABELS[c]}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Next renewal date</label>
            <input
              type="date"
              value={renewal_date}
              onChange={e => set_renewal_date(e.target.value)}
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {accounts.length > 0 && (
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">
                Charged to — optional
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
              {deleting ? 'Deleting…' : confirm_delete ? 'Tap again to confirm delete' : 'Delete subscription'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
