import { useState } from 'react'
import { format } from 'date-fns'
import { newRecord } from '../lib/db'
import { save_account } from '../lib/money'
import { useSettings } from '../hooks/useSettings'
import type { Account, CreditCard, AccountType } from '../lib/types'

interface AccountFormProps {
  initial?: Account | CreditCard | null
  onSave: () => void
  onClose: () => void
  onDelete?: () => Promise<void>
}

const TYPE_LABELS: Record<AccountType, string> = {
  cash:        'Cash',
  bank:        'Bank',
  credit_card: 'Credit card',
}

export function AccountForm({ initial, onSave, onClose, onDelete }: AccountFormProps) {
  const today_str = format(new Date(), 'yyyy-MM-dd')
  const is_edit = !!initial
  const settings = useSettings()

  const [acct_type,     set_acct_type]     = useState<AccountType>(initial?.type ?? 'bank')
  const [name,          set_name]          = useState(initial?.name ?? '')
  const [balance,       set_balance]       = useState(initial?.openingBalance ?? '0')

  // Credit card fields
  const cc = initial as CreditCard | null | undefined
  const [credit_limit,   set_credit_limit]   = useState(cc?.creditLimit ?? '')
  const [statement_day,  set_statement_day]  = useState(String(cc?.statementDay ?? 1))
  const [due_day,        set_due_day]        = useState(String(cc?.dueDay ?? 20))
  const [interest_rate,  set_interest_rate]  = useState(cc?.interestRateMonthly ?? '')

  const [error,          set_error]          = useState('')
  const [saving,         set_saving]         = useState(false)
  const [deleting,       set_deleting]       = useState(false)
  const [confirm_delete, set_confirm_delete] = useState(false)

  const is_cc = acct_type === 'credit_card'

  async function handle_save() {
    if (!name.trim()) { set_error('Name is required.'); return }
    if (is_cc && !credit_limit) { set_error('Credit limit is required for credit cards.'); return }
    set_error('')
    set_saving(true)
    try {
      let record: Account | CreditCard
      if (is_cc) {
        const cc_fields: Omit<CreditCard, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'schemaVersion'> = {
          type:                acct_type,
          name:                name.trim(),
          openingBalance:      balance || '0',
          openingDate:         initial?.openingDate ?? today_str,
          creditLimit:         credit_limit,
          statementDay:        Math.max(1, Math.min(28, parseInt(statement_day) || 1)),
          dueDay:              Math.max(1, Math.min(30, parseInt(due_day) || 20)),
          minimumDueRule:      'minimum',
          minimumDuePercent:   null,
          interestRateMonthly: interest_rate || '0',
          lateFeeAmount:       '0',
          payingAccountId:     null,
          autoPay:             false,
          rewardPoints:        0,
          lastStatementAmount:    cc?.lastStatementAmount,
          lastStatementPaid:      cc?.lastStatementPaid,
          lastStatementCloseDate: cc?.lastStatementCloseDate,
        }
        record = initial
          ? { ...initial, ...cc_fields, updatedAt: new Date().toISOString() } as CreditCard
          : newRecord<CreditCard>(cc_fields)
      } else {
        const acct_fields: Omit<Account, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'schemaVersion'> = {
          type:           acct_type,
          name:           name.trim(),
          openingBalance: balance || '0',
          openingDate:    initial?.openingDate ?? today_str,
        }
        record = initial
          ? { ...initial, ...acct_fields, updatedAt: new Date().toISOString() } as Account
          : newRecord<Account>(acct_fields)
      }
      await save_account(record)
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
          {is_edit ? 'Edit account' : 'New account'}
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
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">Account type</label>
            <div className="flex gap-2 flex-wrap">
              {(Object.entries(TYPE_LABELS) as [AccountType, string][]).map(([t, label]) => (
                <button
                  key={t}
                  onClick={() => { set_acct_type(t); set_error('') }}
                  className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                    acct_type === t ? 'bg-indigo-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Name</label>
            <input
              type="text"
              value={name}
              onChange={e => set_name(e.target.value)}
              placeholder={is_cc ? 'e.g. HDFC Regalia' : 'e.g. SBI Savings'}
              autoFocus
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">
              {is_cc ? `Current outstanding (${settings.currencySymbol})` : `Current balance (${settings.currencySymbol})`}
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={balance}
              onChange={e => set_balance(e.target.value)}
              placeholder="0"
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {is_cc && (
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">Total amount currently owed on this card.</p>
            )}
          </div>

          {is_cc && (
            <>
              <div>
                <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Credit limit ({settings.currencySymbol})</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={credit_limit}
                  onChange={e => set_credit_limit(e.target.value)}
                  placeholder="e.g. 100000"
                  className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Statement close day (1–28)</label>
                  <input
                    type="number"
                    value={statement_day}
                    onChange={e => set_statement_day(e.target.value)}
                    min="1"
                    max="28"
                    className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Days after close to due date</label>
                  <input
                    type="number"
                    value={due_day}
                    onChange={e => set_due_day(e.target.value)}
                    min="1"
                    max="30"
                    className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Monthly interest rate (%)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={interest_rate}
                  onChange={e => set_interest_rate(e.target.value)}
                  placeholder="e.g. 3.5"
                  className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </>
          )}

          {error && <p className="text-sm text-red-500">{error}</p>}

          {is_edit && onDelete && (
            <button
              onClick={handle_delete}
              disabled={deleting}
              className="w-full py-2.5 text-sm font-medium text-red-600 border border-red-200 rounded-xl disabled:opacity-50"
            >
              {deleting ? 'Deleting…' : confirm_delete ? 'Tap again to confirm delete' : 'Delete account'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
