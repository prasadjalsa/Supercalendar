import { useState, useEffect } from 'react'
import { format, addDays } from 'date-fns'
import {
  list_accounts, delete_account, compute_all_balances,
  list_recent_transactions, delete_transaction,
} from '../lib/money'
import { AccountForm } from '../components/AccountForm'
import { TransactionForm } from '../components/TransactionForm'
import type { Account, CreditCard, Transaction } from '../lib/types'

function fmt_inr(amount: number): string {
  return `₹${Math.abs(amount).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
}

function tx_date_label(date_str: string): string {
  const today = format(new Date(), 'yyyy-MM-dd')
  const yesterday = format(addDays(new Date(), -1), 'yyyy-MM-dd')
  if (date_str === today) return 'Today'
  if (date_str === yesterday) return 'Yesterday'
  return format(new Date(date_str + 'T12:00:00'), 'd MMM yyyy')
}

function group_by_date(txns: Transaction[]): { label: string; date: string; items: Transaction[] }[] {
  const map = new Map<string, Transaction[]>()
  for (const t of txns) {
    const existing = map.get(t.date) ?? []
    map.set(t.date, [...existing, t])
  }
  return Array.from(map.entries()).map(([date, items]) => ({
    date,
    label: tx_date_label(date),
    items,
  }))
}

export function MoneyPage() {
  const [active_tab,    set_active_tab]    = useState<'accounts' | 'transactions'>('accounts')
  const [accounts,      set_accounts]      = useState<(Account | CreditCard)[]>([])
  const [balances,      set_balances]      = useState<Record<string, number>>({})
  const [transactions,  set_transactions]  = useState<Transaction[]>([])
  const [loading,       set_loading]       = useState(true)

  const [show_account_form, set_show_account_form] = useState(false)
  const [editing_account,   set_editing_account]   = useState<Account | CreditCard | null>(null)
  const [show_tx_form,      set_show_tx_form]      = useState(false)
  const [editing_tx,        set_editing_tx]        = useState<Transaction | null>(null)

  useEffect(() => {
    load_data()
  }, [])

  async function load_data() {
    set_loading(true)
    try {
      const [acc, bal, txns] = await Promise.all([
        list_accounts(),
        compute_all_balances(),
        list_recent_transactions(),
      ])
      set_accounts(acc)
      set_balances(bal)
      set_transactions(txns)
    } finally {
      set_loading(false)
    }
  }

  // Forms
  if (show_account_form) {
    const target = editing_account
    return (
      <AccountForm
        initial={target}
        onSave={() => { set_show_account_form(false); set_editing_account(null); load_data() }}
        onClose={() => { set_show_account_form(false); set_editing_account(null) }}
        onDelete={target ? async () => {
          await delete_account(target.id)
          set_show_account_form(false)
          set_editing_account(null)
          load_data()
        } : undefined}
      />
    )
  }

  if (show_tx_form) {
    return (
      <TransactionForm
        initial={editing_tx}
        accounts={accounts}
        onSave={() => { set_show_tx_form(false); set_editing_tx(null); load_data() }}
        onClose={() => { set_show_tx_form(false); set_editing_tx(null) }}
        onDelete={editing_tx ? async () => {
          await delete_transaction(editing_tx.id)
          set_show_tx_form(false)
          set_editing_tx(null)
          load_data()
        } : undefined}
      />
    )
  }

  const groups = group_by_date(transactions)

  return (
    <div className="flex flex-col h-full">
      {/* Page title */}
      <div className="px-4 pt-4 pb-2">
        <h1 className="text-xl font-semibold text-gray-900">Money</h1>
      </div>

      {/* Tab bar */}
      <div className="flex border-b border-gray-100 mx-4">
        <button
          onClick={() => set_active_tab('accounts')}
          className={`flex-1 py-2.5 text-sm font-medium transition-colors ${
            active_tab === 'accounts'
              ? 'text-indigo-600 border-b-2 border-indigo-600'
              : 'text-gray-500'
          }`}
        >
          Accounts
        </button>
        <button
          onClick={() => set_active_tab('transactions')}
          className={`flex-1 py-2.5 text-sm font-medium transition-colors ${
            active_tab === 'transactions'
              ? 'text-indigo-600 border-b-2 border-indigo-600'
              : 'text-gray-500'
          }`}
        >
          Transactions
        </button>
      </div>

      {loading ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <>
          {/* Accounts tab */}
          {active_tab === 'accounts' && (
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
              {accounts.length === 0 ? (
                <div className="text-center py-16 space-y-3">
                  <p className="text-gray-400 text-sm">No accounts added yet.</p>
                  <p className="text-gray-400 text-xs">Add your bank accounts and credit cards to track balances.</p>
                </div>
              ) : (
                accounts.map(account => {
                  const bal = balances[account.id] ?? 0
                  const is_cc = account.type === 'credit_card'
                  const cc = account as CreditCard
                  return (
                    <button
                      key={account.id}
                      onClick={() => { set_editing_account(account); set_show_account_form(true) }}
                      className="w-full bg-white rounded-2xl shadow-sm border border-gray-100 p-4 text-left"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <p className="text-sm font-semibold text-gray-900">{account.name}</p>
                          <p className="text-xs text-gray-400 capitalize mt-0.5">
                            {account.type === 'credit_card' ? 'Credit card' : account.type}
                          </p>
                        </div>
                        <div className="text-right">
                          {is_cc ? (
                            <>
                              <p className={`text-lg font-bold ${bal > 0 ? 'text-orange-600' : 'text-green-600'}`}>
                                {bal > 0 ? `${fmt_inr(bal)} owed` : 'No outstanding'}
                              </p>
                              {cc.creditLimit && (
                                <p className="text-xs text-gray-400">
                                  Limit {fmt_inr(parseFloat(cc.creditLimit))}
                                </p>
                              )}
                            </>
                          ) : (
                            <p className={`text-lg font-bold ${bal >= 0 ? 'text-green-700' : 'text-red-600'}`}>
                              {fmt_inr(bal)}
                            </p>
                          )}
                        </div>
                      </div>
                    </button>
                  )
                })
              )}
              <button
                onClick={() => { set_editing_account(null); set_show_account_form(true) }}
                className="w-full py-3 border-2 border-dashed border-gray-200 rounded-2xl text-sm text-indigo-600 font-medium"
              >
                + Add account
              </button>
            </div>
          )}

          {/* Transactions tab */}
          {active_tab === 'transactions' && (
            <div className="flex-1 overflow-y-auto">
              {/* Header with add button */}
              <div className="flex items-center justify-between px-4 py-3">
                <p className="text-sm text-gray-500">
                  {transactions.length > 0 ? `${transactions.length} recent` : 'No transactions yet'}
                </p>
                <button
                  onClick={() => { set_editing_tx(null); set_show_tx_form(true) }}
                  className="text-sm font-semibold text-indigo-600"
                >
                  + Add
                </button>
              </div>

              {transactions.length === 0 ? (
                <div className="text-center py-16 space-y-3 px-4">
                  <p className="text-gray-400 text-sm">No transactions recorded yet.</p>
                  <button
                    onClick={() => { set_editing_tx(null); set_show_tx_form(true) }}
                    className="text-indigo-600 text-sm font-medium"
                  >
                    Add your first transaction
                  </button>
                </div>
              ) : (
                <div className="pb-4">
                  {groups.map(group => (
                    <div key={group.date}>
                      <p className="px-4 py-2 text-xs font-semibold text-gray-400 uppercase tracking-wide bg-gray-50">
                        {group.label}
                      </p>
                      {group.items.map(tx => {
                        const is_income = tx.type === 'income' || tx.type === 'refund' || tx.type === 'cashback'
                        const is_transfer = tx.type === 'transfer'
                        const display_account = accounts.find(a => a.id === tx.accountId)
                        const label = tx.category ?? (tx.note || tx.type)
                        return (
                          <button
                            key={tx.id}
                            onClick={() => { set_editing_tx(tx); set_show_tx_form(true) }}
                            className="w-full flex items-center gap-3 px-4 py-3 border-b border-gray-50 text-left"
                          >
                            <div className="w-9 h-9 rounded-full bg-indigo-50 flex items-center justify-center text-xs font-bold text-indigo-600 flex-shrink-0">
                              {label.charAt(0).toUpperCase()}
                            </div>
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-gray-800 truncate">{label}</p>
                              <p className="text-xs text-gray-400 truncate">
                                {display_account?.name ?? ''}
                                {tx.note && tx.category ? ` · ${tx.note}` : ''}
                              </p>
                            </div>
                            <p className={`text-sm font-semibold flex-shrink-0 ${
                              is_transfer ? 'text-gray-500' : is_income ? 'text-green-600' : 'text-red-600'
                            }`}>
                              {is_transfer ? '↔ ' : is_income ? '+' : '−'}{fmt_inr(parseFloat(tx.amount))}
                            </p>
                          </button>
                        )
                      })}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}
