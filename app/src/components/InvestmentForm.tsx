import { useState, useEffect } from 'react'
import { newRecord } from '../lib/db'
import { save_investment, list_accounts } from '../lib/money'
import { useSettings } from '../hooks/useSettings'
import type { Investment, InvestmentType, Account, CreditCard } from '../lib/types'

interface InvestmentFormProps {
  initial?: Investment | null
  onSave: () => void
  onClose: () => void
  onDelete?: () => Promise<void>
}

const TYPE_LABELS: Record<InvestmentType, string> = {
  sip:         'SIP',
  mutual_fund: 'Mutual Fund',
  stock:       'Stock',
  other:       'Other',
}

export function InvestmentForm({ initial, onSave, onClose, onDelete }: InvestmentFormProps) {
  const is_edit = !!initial
  const settings = useSettings()

  const [name,         set_name]         = useState(initial?.name ?? '')
  const [inv_type,     set_inv_type]     = useState<InvestmentType>(initial?.type ?? 'mutual_fund')
  const [monthly_amt,  set_monthly_amt]  = useState(initial?.monthlyAmount ?? '')
  const [sip_day,      set_sip_day]      = useState(String(initial?.sipDay ?? 1))
  const [invested,     set_invested]     = useState(initial?.invested ?? '')
  const [current_val,  set_current_val]  = useState(initial?.currentValue ?? '')

  const [error,          set_error]          = useState('')
  const [saving,         set_saving]         = useState(false)
  const [deleting,       set_deleting]       = useState(false)
  const [confirm_delete, set_confirm_delete] = useState(false)
  const [account_id,     set_account_id]     = useState(initial?.accountId ?? '')
  const [accounts,       set_accounts]       = useState<(Account | CreditCard)[]>([])
  const [notify_days_before, set_notify_days_before] = useState<number | null>(initial?.notifyDaysBefore ?? null)

  useEffect(() => {
    list_accounts().then(accs => set_accounts(accs.filter(a => !a.deletedAt))).catch(() => undefined)
  }, [])

  const is_sip = inv_type === 'sip'

  // Gain/loss preview
  const gain_pct = (() => {
    const inv = parseFloat(invested)
    const cur = parseFloat(current_val)
    if (!inv || !cur || inv <= 0) return null
    return ((cur - inv) / inv) * 100
  })()

  async function handle_save() {
    if (!name.trim()) { set_error('Name is required.'); return }
    const inv = parseFloat(invested)
    if (!inv || inv <= 0) { set_error('Enter a valid invested amount.'); return }
    const cur = parseFloat(current_val)
    if (!cur || cur <= 0) { set_error('Enter a valid current value.'); return }
    if (is_sip) {
      const ma = parseFloat(monthly_amt)
      if (!ma || ma <= 0) { set_error('Enter a valid monthly SIP amount.'); return }
    }
    set_error('')
    set_saving(true)
    try {
      type Fields = Omit<Investment, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'schemaVersion'>
      const fields: Fields = {
        name:         name.trim(),
        type:         inv_type,
        monthlyAmount: is_sip ? String(parseFloat(monthly_amt)) : null,
        sipDay:       is_sip ? Math.max(1, Math.min(28, parseInt(sip_day) || 1)) : null,
        invested:     String(inv),
        currentValue: String(cur),
        accountId:        account_id || null,
        notifyDaysBefore: notify_days_before,
      }
      const record: Investment = initial
        ? { ...initial, ...fields, updatedAt: new Date().toISOString() }
        : newRecord<Investment>(fields)
      await save_investment(record)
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
          {is_edit ? 'Edit investment' : 'New investment'}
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
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Name</label>
            <input
              type="text"
              value={name}
              onChange={e => set_name(e.target.value)}
              placeholder="e.g. HDFC Top 100"
              autoFocus
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">Type</label>
            <div className="flex flex-wrap gap-2">
              {(Object.keys(TYPE_LABELS) as InvestmentType[]).map(t => (
                <button
                  key={t}
                  onClick={() => set_inv_type(t)}
                  className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                    inv_type === t ? 'bg-indigo-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                  }`}
                >
                  {TYPE_LABELS[t]}
                </button>
              ))}
            </div>
          </div>

          {is_sip && (
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Monthly SIP ({settings.currencySymbol})</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={monthly_amt}
                  onChange={e => set_monthly_amt(e.target.value)}
                  placeholder="e.g. 5000"
                  className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Debit day (1–28)</label>
                <input
                  type="number"
                  value={sip_day}
                  onChange={e => set_sip_day(e.target.value)}
                  min="1"
                  max="28"
                  className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Total invested ({settings.currencySymbol})</label>
              <input
                type="text"
                inputMode="decimal"
                value={invested}
                onChange={e => set_invested(e.target.value)}
                placeholder="e.g. 50000"
                className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Current value ({settings.currencySymbol})</label>
              <input
                type="text"
                inputMode="decimal"
                value={current_val}
                onChange={e => set_current_val(e.target.value)}
                placeholder="e.g. 56000"
                className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {gain_pct !== null && (
            <div className={`rounded-xl px-4 py-3 ${gain_pct >= 0 ? 'bg-green-50 dark:bg-green-900/30' : 'bg-red-50 dark:bg-red-900/30'}`}>
              <p className={`text-sm font-semibold ${gain_pct >= 0 ? 'text-green-700 dark:text-green-200' : 'text-red-700 dark:text-red-200'}`}>
                {gain_pct >= 0 ? '+' : ''}{gain_pct.toFixed(1)}% return
              </p>
              <p className={`text-xs mt-0.5 ${gain_pct >= 0 ? 'text-green-500 dark:text-green-400' : 'text-red-400 dark:text-red-300'}`}>
                {gain_pct >= 0 ? 'Gain' : 'Loss'} of {settings.currencySymbol}{Math.abs(parseFloat(current_val) - parseFloat(invested)).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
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
              {deleting ? 'Deleting…' : confirm_delete ? 'Tap again to confirm delete' : 'Delete investment'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
