import { useState, useEffect } from 'react'
import { format, addDays, addMonths } from 'date-fns'
import { useSyncRefresh } from '../hooks/useSyncRefresh'
import {
  list_accounts, delete_account, compute_all_balances,
  list_recent_transactions, delete_transaction,
  list_card_emis,
} from '../lib/money'
import { statement_close_date, card_due_date } from '../lib/finance'
import { AccountForm } from '../components/AccountForm'
import { TransactionForm } from '../components/TransactionForm'
import { CardEMIForm } from '../components/CardEMIForm'
import type { Account, CreditCard, Transaction, CardEMI } from '../lib/types'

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
  const today_str = format(new Date(), 'yyyy-MM-dd')

  const [active_tab,       set_active_tab]       = useState<'accounts' | 'transactions'>('accounts')
  const refresh_key = useSyncRefresh()
  const [accounts,         set_accounts]         = useState<(Account | CreditCard)[]>([])
  const [balances,         set_balances]         = useState<Record<string, number>>({})
  const [transactions,     set_transactions]     = useState<Transaction[]>([])
  const [card_emis,        set_card_emis]        = useState<CardEMI[]>([])
  const [loading,          set_loading]          = useState(true)
  const [expanded_card_id, set_expanded_card_id] = useState<string | null>(null)

  const [show_account_form, set_show_account_form] = useState(false)
  const [editing_account,   set_editing_account]   = useState<Account | CreditCard | null>(null)
  const [show_tx_form,      set_show_tx_form]      = useState(false)
  const [editing_tx,        set_editing_tx]        = useState<Transaction | null>(null)
  const [show_emi_form,     set_show_emi_form]     = useState(false)
  const [emi_tx,            set_emi_tx]            = useState<Transaction | null>(null)
  const [emi_card,          set_emi_card]          = useState<CreditCard | null>(null)

  useEffect(() => {
    load_data()
  }, [refresh_key])

  async function load_data() {
    set_loading(true)
    try {
      const [acc, bal, txns, emis] = await Promise.all([
        list_accounts(),
        compute_all_balances(),
        list_recent_transactions(),
        list_card_emis(),
      ])
      set_accounts(acc)
      set_balances(bal)
      set_transactions(txns)
      set_card_emis(emis)
    } finally {
      set_loading(false)
    }
  }

  // Forms — full-screen overlays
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

  if (show_emi_form && emi_tx && emi_card) {
    const tx_ref = emi_tx
    return (
      <CardEMIForm
        transaction={tx_ref}
        card={emi_card}
        onSave={() => { set_show_emi_form(false); set_emi_tx(null); set_emi_card(null); load_data() }}
        onClose={() => { set_show_emi_form(false); set_emi_tx(null); set_emi_card(null) }}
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
                  const is_expanded = expanded_card_id === account.id

                  if (is_cc) {
                    // Credit card: tap toggles expansion
                    const next_close = statement_close_date(today_str, cc.statementDay)
                    const prev_close = addMonths(new Date(next_close), -1).toISOString().slice(0, 10)
                    const due_date   = card_due_date(next_close, cc.dueDay)
                    const limit_num  = parseFloat(cc.creditLimit) || 0
                    const available  = limit_num > 0 ? limit_num - bal : 0
                    const util_pct   = limit_num > 0 ? (bal / limit_num) * 100 : 0

                    // Unbilled spends: CC expenses since previous statement close, not yet converted to EMI
                    // Uses the recent transactions list (last 50); sufficient for most unbilled periods
                    const unbilled = transactions.filter(
                      t => t.accountId === account.id
                        && t.date > prev_close
                        && (t.type === 'expense')
                        && !t.emiId,
                    )
                    const active_emis = card_emis.filter(e => e.cardId === account.id && e.status === 'active')

                    return (
                      <div key={account.id} className="bg-white rounded-2xl shadow-sm border border-gray-100 overflow-hidden">
                        {/* Card header row */}
                        <button
                          onClick={() => set_expanded_card_id(is_expanded ? null : account.id)}
                          className="w-full p-4 text-left"
                        >
                          <div className="flex items-start justify-between">
                            <div>
                              <p className="text-sm font-semibold text-gray-900">{account.name}</p>
                              <p className="text-xs text-gray-400 mt-0.5">Credit card</p>
                            </div>
                            <div className="text-right flex items-center gap-2">
                              <div>
                                <p className={`text-lg font-bold ${bal > 0 ? 'text-orange-600' : 'text-green-600'}`}>
                                  {bal > 0 ? `${fmt_inr(bal)} owed` : 'No outstanding'}
                                </p>
                                {cc.creditLimit && (
                                  <p className="text-xs text-gray-400">
                                    Limit {fmt_inr(parseFloat(cc.creditLimit))}
                                  </p>
                                )}
                              </div>
                              <span className="text-gray-400 text-sm">{is_expanded ? '▲' : '▼'}</span>
                            </div>
                          </div>
                        </button>

                        {/* Expanded detail */}
                        {is_expanded && (
                          <div className="border-t border-gray-100 px-4 py-3 space-y-4 bg-gray-50">

                            {/* Statement / due info */}
                            <div className="flex gap-3 text-xs text-gray-500">
                              <span>Closes <strong className="text-gray-700">{next_close}</strong></span>
                              <span>·</span>
                              <span>Due <strong className="text-gray-700">{due_date}</strong></span>
                            </div>

                            {/* Available limit */}
                            {limit_num > 0 && (
                              <div>
                                <div className="flex justify-between text-xs mb-1">
                                  <span className="text-gray-500">Available limit</span>
                                  <span className={`font-medium ${util_pct >= 80 ? 'text-red-600' : util_pct >= 30 ? 'text-amber-600' : 'text-green-700'}`}>
                                    {fmt_inr(available)} ({Math.round(util_pct)}% used)
                                  </span>
                                </div>
                                <div className="h-1.5 bg-gray-200 rounded-full overflow-hidden">
                                  <div
                                    className={`h-full rounded-full ${util_pct >= 80 ? 'bg-red-500' : util_pct >= 30 ? 'bg-amber-400' : 'bg-green-500'}`}
                                    style={{ width: `${Math.min(100, util_pct)}%` }}
                                  />
                                </div>
                              </div>
                            )}

                            {/* Unbilled spends */}
                            {unbilled.length > 0 && (
                              <div>
                                <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Unbilled spends</p>
                                <div className="space-y-1">
                                  {unbilled.map(tx => (
                                    <div key={tx.id} className="flex items-center justify-between bg-white rounded-xl px-3 py-2.5">
                                      <div className="flex-1 min-w-0">
                                        <p className="text-sm font-medium text-gray-800 truncate">
                                          {tx.category ?? tx.note ?? tx.type}
                                        </p>
                                        <p className="text-xs text-gray-400">{tx.date}</p>
                                      </div>
                                      <div className="flex items-center gap-2 flex-shrink-0">
                                        <span className="text-sm font-semibold text-red-600">
                                          {fmt_inr(parseFloat(tx.amount))}
                                        </span>
                                        <button
                                          onClick={() => {
                                            set_emi_tx(tx)
                                            set_emi_card(cc)
                                            set_show_emi_form(true)
                                          }}
                                          className="text-xs font-semibold text-indigo-600 bg-indigo-50 px-2 py-1 rounded-lg"
                                        >
                                          → EMI
                                        </button>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Active CardEMIs */}
                            {active_emis.length > 0 && (
                              <div>
                                <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide mb-2">Active EMIs</p>
                                <div className="space-y-1">
                                  {active_emis.map(emi => (
                                    <div key={emi.id} className="flex items-center justify-between bg-white rounded-xl px-3 py-2.5">
                                      <p className="text-sm text-gray-700">
                                        EMI · {emi.tenureMonths} months
                                      </p>
                                      <span className="text-sm font-semibold text-gray-700">
                                        {fmt_inr(parseFloat(emi.installmentAmount))}/mo
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* Edit button */}
                            <button
                              onClick={() => { set_editing_account(cc); set_show_account_form(true) }}
                              className="w-full py-2 text-sm font-medium text-gray-600 bg-white border border-gray-200 rounded-xl"
                            >
                              Edit card details
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  }

                  // Non-CC account: tap opens AccountForm
                  return (
                    <button
                      key={account.id}
                      onClick={() => { set_editing_account(account); set_show_account_form(true) }}
                      className="w-full bg-white rounded-2xl shadow-sm border border-gray-100 p-4 text-left"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <p className="text-sm font-semibold text-gray-900">{account.name}</p>
                          <p className="text-xs text-gray-400 capitalize mt-0.5">{account.type}</p>
                        </div>
                        <p className={`text-lg font-bold ${bal >= 0 ? 'text-green-700' : 'text-red-600'}`}>
                          {fmt_inr(bal)}
                        </p>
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
                                {tx.emiId ? ' · EMI' : ''}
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
