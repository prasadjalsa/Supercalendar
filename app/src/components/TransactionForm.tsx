import { useState } from 'react'
import { format } from 'date-fns'
import { newRecord } from '../lib/db'
import { save_transaction } from '../lib/money'
import { useSettings } from '../hooks/useSettings'
import type { Account, CreditCard, Transaction, TransactionType } from '../lib/types'

interface TransactionFormProps {
  initial?: Transaction | null
  accounts: (Account | CreditCard)[]
  onSave: () => void
  onClose: () => void
  onDelete?: () => Promise<void>
}

const EXPENSE_CATEGORIES = [
  'Food', 'Transport', 'Shopping', 'Entertainment',
  'Health', 'Education', 'Utilities', 'Personal',
  'Travel', 'Home', 'Subscriptions', 'Other',
]

const INCOME_CATEGORIES = [
  'Salary', 'Freelance', 'Business', 'Investment Returns', 'Gift', 'Other',
]

const TYPE_LABELS: Record<TransactionType, string> = {
  expense:    'Expense',
  income:     'Income',
  transfer:   'Transfer',
  refund:     'Refund',
  cashback:   'Cashback',
  adjustment: 'Adjustment',
}

export function TransactionForm({ initial, accounts, onSave, onClose, onDelete }: TransactionFormProps) {
  const today_str = format(new Date(), 'yyyy-MM-dd')
  const is_edit = !!initial
  const settings = useSettings()

  const first_account_id = accounts[0]?.id ?? ''

  const [tx_type,     set_tx_type]     = useState<TransactionType>(initial?.type ?? 'expense')
  const [amount,      set_amount]      = useState(initial?.amount ?? '')
  const [account_id,  set_account_id]  = useState(initial?.accountId ?? first_account_id)
  const [to_acct_id,  set_to_acct_id]  = useState(initial?.toAccountId ?? '')
  const [category,    set_category]    = useState<string | null>(initial?.category ?? null)
  const [date_val,    set_date_val]    = useState(initial?.date ?? today_str)
  const [note,        set_note]        = useState(initial?.note ?? '')

  const [error,          set_error]          = useState('')
  const [saving,         set_saving]         = useState(false)
  const [deleting,       set_deleting]       = useState(false)
  const [confirm_delete, set_confirm_delete] = useState(false)

  const is_transfer = tx_type === 'transfer'
  const show_category = !is_transfer

  const chips = tx_type === 'income' ? INCOME_CATEGORIES : EXPENSE_CATEGORIES

  async function handle_save() {
    const amount_num = parseFloat(amount)
    if (!amount_num || amount_num <= 0) { set_error('Enter a valid amount.'); return }
    if (!account_id) { set_error('Select an account.'); return }
    if (is_transfer && !to_acct_id) { set_error('Select the destination account.'); return }
    if (is_transfer && to_acct_id === account_id) { set_error('Source and destination accounts must differ.'); return }
    set_error('')
    set_saving(true)
    try {
      const fields: Omit<Transaction, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'schemaVersion'> = {
        date:                  date_val,
        amount:                String(amount_num),
        type:                  tx_type,
        category:              show_category ? (category || null) : null,
        tags:                  [],
        paymentMethod:         null,
        accountId:             account_id,
        toAccountId:           is_transfer ? (to_acct_id || null) : null,
        note:                  note.trim(),
        attachment:            null,
        recurringId:           null,
        emiId:                 null,
        originalTransactionId: null,
        reimbursable:          false,
        taxTag:                null,
      }
      const record: Transaction = initial
        ? { ...initial, ...fields, updatedAt: new Date().toISOString() }
        : newRecord<Transaction>(fields)
      await save_transaction(record)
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

  const main_types: TransactionType[] = ['expense', 'income', 'transfer']

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-gray-900">
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-700">
        <button onClick={onClose} className="text-sm text-gray-500 dark:text-gray-400 font-medium">Cancel</button>
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">
          {is_edit ? 'Edit transaction' : 'New transaction'}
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

          {/* Amount — large, prominent */}
          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Amount ({settings.currencySymbol})</label>
            <input
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={e => set_amount(e.target.value)}
              placeholder="0"
              autoFocus
              className="w-full text-3xl font-bold border border-gray-200 dark:border-gray-600 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500"
            />
          </div>

          {/* Transaction type */}
          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">Type</label>
            <div className="flex gap-2">
              {main_types.map(t => (
                <button
                  key={t}
                  onClick={() => { set_tx_type(t); set_category(null) }}
                  className={`flex-1 py-2 rounded-xl text-sm font-medium transition-colors ${
                    tx_type === t ? 'bg-indigo-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                  }`}
                >
                  {TYPE_LABELS[t]}
                </button>
              ))}
            </div>
          </div>

          {/* Account */}
          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">
              {is_transfer ? 'From account' : 'Account'}
            </label>
            <select
              value={account_id}
              onChange={e => set_account_id(e.target.value)}
              className="w-full text-base border border-gray-200 dark:border-gray-600 rounded-xl px-4 py-2.5 bg-white dark:bg-gray-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              {accounts.length === 0 && <option value="">No accounts — add one first</option>}
              {accounts.map(a => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </div>

          {/* To account — transfers only */}
          {is_transfer && (
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">To account</label>
              <select
                value={to_acct_id}
                onChange={e => set_to_acct_id(e.target.value)}
                className="w-full text-base border border-gray-200 dark:border-gray-600 rounded-xl px-4 py-2.5 bg-white dark:bg-gray-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">Select account</option>
                {accounts.filter(a => a.id !== account_id).map(a => (
                  <option key={a.id} value={a.id}>{a.name}</option>
                ))}
              </select>
            </div>
          )}

          {/* Category chips */}
          {show_category && (
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">Category</label>
              <div className="flex gap-2 flex-wrap">
                {chips.map(chip => (
                  <button
                    key={chip}
                    onClick={() => set_category(prev => prev === chip ? null : chip)}
                    className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                      category === chip ? 'bg-indigo-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                    }`}
                  >
                    {chip}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Date */}
          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Date</label>
            <input
              type="date"
              value={date_val}
              onChange={e => set_date_val(e.target.value)}
              className="w-full text-base border border-gray-200 dark:border-gray-600 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:bg-gray-800 dark:text-white"
            />
          </div>

          {/* Note */}
          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Note (optional)</label>
            <input
              type="text"
              value={note}
              onChange={e => set_note(e.target.value)}
              placeholder="What was this for?"
              className="w-full text-base border border-gray-200 dark:border-gray-600 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500"
            />
          </div>

          {error && <p className="text-sm text-red-500">{error}</p>}

          {is_edit && onDelete && (
            <button
              onClick={handle_delete}
              disabled={deleting}
              className="w-full py-2.5 text-sm font-medium text-red-600 border border-red-200 rounded-xl disabled:opacity-50"
            >
              {deleting ? 'Deleting…' : confirm_delete ? 'Tap again to confirm delete' : 'Delete transaction'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
