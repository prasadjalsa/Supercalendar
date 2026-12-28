import { useState, useEffect } from 'react'
import { format, addMonths, subMonths, startOfMonth, endOfMonth } from 'date-fns'
import { useSyncRefresh } from '../hooks/useSyncRefresh'
import { SyncIndicator } from '../components/SyncIndicator'
import { list_all_transactions, delete_transaction, list_accounts } from '../lib/money'
import { TransactionForm } from '../components/TransactionForm'
import { fmt_currency } from '../lib/settings'
import { useSettings } from '../hooks/useSettings'
import type { Transaction, Account, CreditCard } from '../lib/types'

const TYPE_STYLES: Record<string, { dot: string; text: string; sign: string }> = {
  expense:    { dot: 'bg-red-400',    text: 'text-red-500',    sign: '−' },
  income:     { dot: 'bg-green-400',  text: 'text-green-600',  sign: '+' },
  transfer:   { dot: 'bg-blue-400',   text: 'text-blue-500',   sign: '→' },
  refund:     { dot: 'bg-teal-400',   text: 'text-teal-600',   sign: '+' },
  cashback:   { dot: 'bg-teal-400',   text: 'text-teal-600',   sign: '+' },
  adjustment: { dot: 'bg-gray-400',   text: 'text-gray-500',   sign: '±' },
}

export function TransactionsPage({ embedded = false }: { embedded?: boolean }) {
  const settings    = useSettings()
  const refresh_key = useSyncRefresh()

  const [current_month, set_current_month] = useState(() => new Date())
  const [transactions,  set_transactions]  = useState<Transaction[]>([])
  const [accounts,      set_accounts]      = useState<(Account | CreditCard)[]>([])
  const [loading,       set_loading]       = useState(true)
  const [form_open,     set_form_open]     = useState(false)
  const [editing_tx,    set_editing_tx]    = useState<Transaction | null>(null)

  const month_start = format(startOfMonth(current_month), 'yyyy-MM-dd')
  const month_end   = format(endOfMonth(current_month),   'yyyy-MM-dd')

  useEffect(() => {
    void load()
  }, [current_month, refresh_key])

  async function load() {
    set_loading(true)
    try {
      const [all_txns, accs] = await Promise.all([list_all_transactions(), list_accounts()])
      set_transactions(all_txns.filter(t => t.date >= month_start && t.date <= month_end))
      set_accounts(accs.filter(a => !a.deletedAt))
    } finally {
      set_loading(false)
    }
  }

  // Monthly summary
  const total_income  = transactions
    .filter(t => t.type === 'income' || t.type === 'refund' || t.type === 'cashback')
    .reduce((s, t) => s + parseFloat(t.amount), 0)
  const total_expense = transactions
    .filter(t => t.type === 'expense')
    .reduce((s, t) => s + parseFloat(t.amount), 0)
  const net = total_income - total_expense

  // Group by date, most recent first
  const grouped: Record<string, Transaction[]> = {}
  for (const t of transactions) {
    if (!grouped[t.date]) grouped[t.date] = []
    grouped[t.date].push(t)
  }
  const sorted_dates = Object.keys(grouped).sort((a, b) => b.localeCompare(a))

  const account_map = new Map(accounts.map(a => [a.id, a.name]))

  function open_add()             { set_editing_tx(null); set_form_open(true) }
  function open_edit(tx: Transaction) { set_editing_tx(tx);   set_form_open(true) }
  function close_form()           { set_form_open(false); set_editing_tx(null) }
  function on_save()              { close_form(); void load() }

  if (form_open) {
    return (
      <TransactionForm
        initial={editing_tx}
        accounts={accounts}
        onSave={on_save}
        onClose={close_form}
        onDelete={editing_tx ? async () => {
          await delete_transaction(editing_tx.id)
          close_form()
          void load()
        } : undefined}
      />
    )
  }

  return (
    <div className={embedded ? '' : 'min-h-screen bg-gray-50 dark:bg-gray-900 pb-6'}>

      {/* Header — hidden when embedded; MoneyPage provides the outer header */}
      {!embedded && (
        <div className="bg-white dark:bg-gray-900 border-b border-gray-100 dark:border-gray-700 px-4 py-3 flex items-center justify-between">
          <h1 className="text-lg font-semibold text-gray-900 dark:text-white">Transactions</h1>
          <SyncIndicator />
        </div>
      )}

      {/* Month navigation */}
      <div className="bg-white dark:bg-gray-900 px-4 py-2 flex items-center justify-between border-b border-gray-100 dark:border-gray-700">
        <button
          onClick={() => set_current_month(m => subMonths(m, 1))}
          className="p-2 text-gray-500 dark:text-gray-400"
          aria-label="Previous month"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path d="M15 19l-7-7 7-7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>
        <span className="text-sm font-semibold text-gray-800 dark:text-gray-100">
          {format(current_month, 'MMMM yyyy')}
        </span>
        <button
          onClick={() => set_current_month(m => addMonths(m, 1))}
          className="p-2 text-gray-500 dark:text-gray-400"
          aria-label="Next month"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path d="M9 5l7 7-7 7" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>
      </div>

      {/* Monthly summary */}
      {(total_income > 0 || total_expense > 0) && (
        <div className="mx-4 mt-4 bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-700 p-4">
          <div className="flex justify-around">
            <div className="text-center">
              <p className="text-xs text-gray-400 dark:text-gray-500 mb-0.5">Income</p>
              <p className="text-sm font-semibold text-green-600">+{fmt_currency(total_income, settings.currencySymbol)}</p>
            </div>
            <div className="w-px bg-gray-100 dark:bg-gray-700" />
            <div className="text-center">
              <p className="text-xs text-gray-400 dark:text-gray-500 mb-0.5">Expense</p>
              <p className="text-sm font-semibold text-red-500">−{fmt_currency(total_expense, settings.currencySymbol)}</p>
            </div>
            <div className="w-px bg-gray-100 dark:bg-gray-700" />
            <div className="text-center">
              <p className="text-xs text-gray-400 dark:text-gray-500 mb-0.5">Net</p>
              <p className={`text-sm font-semibold ${net >= 0 ? 'text-gray-800 dark:text-gray-100' : 'text-red-500'}`}>
                {net >= 0 ? '+' : '−'}{fmt_currency(Math.abs(net), settings.currencySymbol)}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* List */}
      <div className="mt-4 px-4 space-y-4">
        {loading ? (
          <div className="flex justify-center py-12">
            <div className="w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : sorted_dates.length === 0 ? (
          <div className="text-center py-16">
            <p className="text-gray-400 dark:text-gray-500 text-sm">No transactions this month.</p>
            <p className="text-gray-400 dark:text-gray-500 text-xs mt-1">Tap + to add one.</p>
          </div>
        ) : (
          sorted_dates.map(date => (
            <div key={date}>
              <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-2">
                {format(new Date(date + 'T12:00:00'), 'd MMM, EEE')}
              </p>
              <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-700 divide-y divide-gray-50 dark:divide-gray-700 overflow-hidden">
                {grouped[date].map(tx => {
                  const style = TYPE_STYLES[tx.type] ?? TYPE_STYLES['adjustment']
                  return (
                    <button
                      key={tx.id}
                      onClick={() => open_edit(tx)}
                      className="w-full flex items-center gap-3 px-4 py-3 text-left"
                    >
                      <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${style.dot}`} />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-gray-800 dark:text-gray-100 truncate">
                          {tx.note || tx.category || tx.type}
                        </p>
                        <p className="text-xs text-gray-400 dark:text-gray-500 truncate">
                          {tx.category && tx.note ? `${tx.category} · ` : ''}
                          {account_map.get(tx.accountId) ?? ''}
                          {tx.type === 'transfer' && tx.toAccountId
                            ? ` → ${account_map.get(tx.toAccountId) ?? ''}`
                            : ''}
                        </p>
                      </div>
                      <p className={`text-sm font-semibold flex-shrink-0 ${style.text}`}>
                        {style.sign}{fmt_currency(parseFloat(tx.amount), settings.currencySymbol)}
                      </p>
                    </button>
                  )
                })}
              </div>
            </div>
          ))
        )}
      </div>

      {/* FAB */}
      <button
        onClick={open_add}
        aria-label="Add transaction"
        className="fixed right-4 bottom-24 w-12 h-12 bg-indigo-600 text-white rounded-full shadow-lg flex items-center justify-center text-2xl leading-none"
      >
        +
      </button>

    </div>
  )
}
