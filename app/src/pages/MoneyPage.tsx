import { useState, useEffect } from 'react'
import { format, addMonths } from 'date-fns'
import { useSyncRefresh } from '../hooks/useSyncRefresh'
import { SyncIndicator } from '../components/SyncIndicator'
import {
  list_accounts, delete_account, compute_all_balances,
  save_account, list_card_emis,
} from '../lib/money'
import { statement_close_date, card_due_date } from '../lib/finance'
import { AccountForm } from '../components/AccountForm'
import { TransactionsPage } from './TransactionsPage'
import type { Account, CreditCard, CardEMI } from '../lib/types'
import { fmt_currency } from '../lib/settings'
import { useSettings } from '../hooks/useSettings'

type MoneyTab = 'accounts' | 'transactions'

export function MoneyPage() {
  const settings = useSettings()
  const today_str = format(new Date(), 'yyyy-MM-dd')
  const refresh_key = useSyncRefresh()

  const [active_tab,       set_active_tab]       = useState<MoneyTab>('accounts')
  const [accounts,         set_accounts]         = useState<(Account | CreditCard)[]>([])
  const [balances,         set_balances]         = useState<Record<string, number>>({})
  const [card_emis,        set_card_emis]        = useState<CardEMI[]>([])
  const [loading,          set_loading]          = useState(true)
  const [expanded_card_id, set_expanded_card_id] = useState<string | null>(null)

  const [show_account_form, set_show_account_form] = useState(false)
  const [editing_account,   set_editing_account]   = useState<Account | CreditCard | null>(null)

  // Per-card inline state for statement entry and payments
  const [stmt_input,      set_stmt_input]      = useState<Record<string, string>>({})
  const [pay_input,       set_pay_input]       = useState<Record<string, string>>({})
  const [pay_saving,      set_pay_saving]      = useState<string | null>(null)
  const [editing_stmt_id, set_editing_stmt_id] = useState<string | null>(null)

  useEffect(() => { load_data() }, [refresh_key])

  async function load_data() {
    set_loading(true)
    try {
      const [acc, bal, emis] = await Promise.all([
        list_accounts(),
        compute_all_balances(),
        list_card_emis(),
      ])
      set_accounts(acc)
      set_balances(bal)
      set_card_emis(emis)
    } finally {
      set_loading(false)
    }
  }

  // Record the last statement amount for a CC and reset paid amount
  async function handle_set_statement(cc: CreditCard, close_date: string) {
    const amount = stmt_input[cc.id] ?? ''
    if (!parseFloat(amount)) return
    const updated: CreditCard = {
      ...cc,
      lastStatementAmount:    amount,
      lastStatementCloseDate: close_date,
      lastStatementPaid:      '0',
      updatedAt:              new Date().toISOString(),
    }
    set_pay_saving(cc.id)
    await save_account(updated)
    set_stmt_input(prev => ({ ...prev, [cc.id]: '' }))
    set_pay_saving(null)
    load_data()
  }

  // Update only the billed amount on an existing statement — preserves paid amount and close date.
  async function handle_edit_statement(cc: CreditCard) {
    const amount = stmt_input[cc.id] ?? ''
    if (!parseFloat(amount)) return
    const updated: CreditCard = {
      ...cc,
      lastStatementAmount: amount,
      updatedAt:           new Date().toISOString(),
    }
    set_pay_saving(cc.id)
    await save_account(updated)
    set_stmt_input(prev => ({ ...prev, [cc.id]: '' }))
    set_editing_stmt_id(null)
    set_pay_saving(null)
    load_data()
  }

  // Record a payment against the last statement; reduces outstanding balance
  async function handle_pay(cc: CreditCard, bal: number, full: boolean) {
    const billed = parseFloat(cc.lastStatementAmount ?? '0')
    const already_paid = parseFloat(cc.lastStatementPaid ?? '0')
    const remaining = billed - already_paid
    const payment = full ? remaining : parseFloat(pay_input[cc.id] ?? '0')
    if (!payment || payment <= 0) return
    const new_paid    = already_paid + Math.min(payment, remaining)
    const new_balance = Math.max(0, bal - payment)
    const updated: CreditCard = {
      ...cc,
      lastStatementPaid: String(new_paid),
      openingBalance:    String(new_balance),
      updatedAt:         new Date().toISOString(),
    }
    set_pay_saving(cc.id)
    await save_account(updated)
    set_pay_input(prev => ({ ...prev, [cc.id]: '' }))
    set_pay_saving(null)
    load_data()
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

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-4 pt-4 pb-2 flex items-center justify-between">
        <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Money</h1>
        <div className="flex items-center gap-3">
          <SyncIndicator />
          {active_tab === 'accounts' && (
            <button
              onClick={() => { set_editing_account(null); set_show_account_form(true) }}
              className="text-sm font-semibold text-indigo-600"
            >
              + Add account
            </button>
          )}
        </div>
      </div>

      {/* Tab switcher */}
      <div className="flex px-4 pb-2 gap-1">
        {(['accounts', 'transactions'] as MoneyTab[]).map(tab => (
          <button
            key={tab}
            onClick={() => set_active_tab(tab)}
            className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors ${
              active_tab === tab
                ? 'bg-indigo-600 text-white'
                : 'text-gray-500 dark:text-gray-400 bg-gray-100 dark:bg-gray-800'
            }`}
          >
            {tab === 'accounts' ? 'Accounts' : 'Transactions'}
          </button>
        ))}
      </div>

      {/* Transactions tab — full embedded view */}
      {active_tab === 'transactions' && (
        <div className="flex-1 overflow-y-auto">
          <TransactionsPage embedded />
        </div>
      )}

      {/* Accounts tab */}
      {active_tab === 'accounts' && (
      <>
      {loading ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-4 py-2 space-y-3">
          {accounts.length === 0 ? (
            <div className="text-center py-16 space-y-3">
              <p className="text-gray-400 dark:text-gray-500 text-sm">No accounts added yet.</p>
              <p className="text-gray-400 dark:text-gray-500 text-xs">Add your bank accounts and credit cards to get started.</p>
            </div>
          ) : (() => {
            const bank_accs = accounts.filter(a => a.type === 'bank')
            const cc_accs   = accounts.filter(a => a.type === 'credit_card')
            const cash_accs = accounts.filter(a => a.type === 'cash')

            const render_account = (account: Account | CreditCard) => {
              const bal = balances[account.id] ?? 0
              const is_cc = account.type === 'credit_card'
              const cc = account as CreditCard
              const is_expanded = expanded_card_id === account.id

              if (is_cc) {
                const current_cycle_close = statement_close_date(today_str, cc.statementDay)
                const last_close          = addMonths(new Date(current_cycle_close), -1).toISOString().slice(0, 10)
                const bill_due            = card_due_date(last_close, cc.dueDay)
                const limit_num           = parseFloat(cc.creditLimit) || 0
                const available           = limit_num > 0 ? limit_num - bal : 0
                const util_pct            = limit_num > 0 ? (bal / limit_num) * 100 : 0

                const billed_amount  = parseFloat(cc.lastStatementAmount ?? '0')
                const billed_paid    = parseFloat(cc.lastStatementPaid ?? '0')
                const billed_remaining = Math.max(0, billed_amount - billed_paid)
                // current cycle spend = total outstanding minus what's still owed on last statement
                const unbilled_amount  = Math.max(0, bal - billed_remaining)

                // Statement is current if lastStatementCloseDate matches the last closed cycle
                const stmt_is_current = cc.lastStatementCloseDate === last_close
                const active_emis = card_emis.filter(e => e.cardId === account.id && e.status === 'active')

                return (
                  <div key={account.id} className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden">
                    {/* Card header */}
                    <button
                      onClick={() => set_expanded_card_id(is_expanded ? null : account.id)}
                      className="w-full p-4 text-left"
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <p className="text-sm font-semibold text-gray-900 dark:text-white">{account.name}</p>
                          <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
                            {billed_remaining > 0 ? `Bill due ${bill_due}` : 'Credit card'}
                          </p>
                        </div>
                        <div className="text-right flex items-center gap-2">
                          <div>
                            <p className={`text-lg font-bold ${bal > 0 ? 'text-orange-600' : 'text-green-600'}`}>
                            {bal > 0 ? `${fmt_currency(bal, settings.currencySymbol)} owed` : 'No outstanding'}
                            </p>
                            {cc.creditLimit && (
                              <p className="text-xs text-gray-400 dark:text-gray-500">
                                Limit {fmt_currency(parseFloat(cc.creditLimit), settings.currencySymbol)}
                              </p>
                            )}
                          </div>
                          <span className="text-gray-400 dark:text-gray-500 text-sm">{is_expanded ? '▲' : '▼'}</span>
                        </div>
                      </div>
                    </button>

                    {/* Expanded detail */}
                    {is_expanded && (
                      <div className="border-t border-gray-100 dark:border-gray-700 px-4 py-3 space-y-4 bg-gray-50 dark:bg-gray-700">

                        {/* Last statement */}
                        {stmt_is_current ? (
                          <div className="bg-white dark:bg-gray-800 rounded-xl px-3 py-2.5 space-y-2">
                            <div className="flex items-center justify-between">
                              <div>
                                <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">Last statement</p>
                                <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">Due {bill_due}</p>
                              </div>
                              <div className="flex items-center gap-2">
                                <p className={`text-sm font-bold ${billed_remaining > 0 ? 'text-orange-600' : 'text-green-600'}`}>
                                  {billed_remaining > 0 ? `${fmt_currency(billed_remaining, settings.currencySymbol)} remaining` : 'Paid ✓'}
                                </p>
                                <button
                                  onClick={() => {
                                    set_stmt_input(prev => ({ ...prev, [cc.id]: cc.lastStatementAmount ?? '' }))
                                    set_editing_stmt_id(cc.id)
                                  }}
                                  className="text-xs text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300"
                                >
                                  Edit
                                </button>
                              </div>
                            </div>
                            {billed_paid > 0 && billed_remaining > 0 && (
                              <p className="text-xs text-gray-400 dark:text-gray-500">{fmt_currency(billed_paid, settings.currencySymbol)} paid of {fmt_currency(billed_amount, settings.currencySymbol)}</p>
                            )}
                            {/* Inline bill amount editor */}
                            {editing_stmt_id === cc.id && (
                              <div className="flex gap-2 items-center pt-1">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={stmt_input[cc.id] ?? ''}
                                  onChange={e => set_stmt_input(prev => ({ ...prev, [cc.id]: e.target.value }))}
                                  placeholder={`Bill amount (${settings.currencySymbol})`}
                                  className="flex-1 text-sm border border-gray-200 dark:border-gray-600 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white dark:bg-gray-800 dark:text-white dark:placeholder-gray-500"
                                  autoFocus
                                />
                                <button
                                  onClick={() => handle_edit_statement(cc)}
                                  disabled={pay_saving === cc.id}
                                  className="text-xs font-semibold text-indigo-600 bg-indigo-50 dark:bg-indigo-900/30 px-2.5 py-1.5 rounded-lg disabled:opacity-50"
                                >
                                  Save
                                </button>
                                <button
                                  onClick={() => set_editing_stmt_id(null)}
                                  className="text-xs text-gray-400 dark:text-gray-500 px-1"
                                >
                                  Cancel
                                </button>
                              </div>
                            )}
                            {billed_remaining > 0 && editing_stmt_id !== cc.id && (
                              <div className="flex gap-2 items-center pt-1">
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={pay_input[cc.id] ?? ''}
                                  onChange={e => set_pay_input(prev => ({ ...prev, [cc.id]: e.target.value }))}
                                  placeholder={`Partial (${settings.currencySymbol})`}
                                  className="flex-1 text-sm border border-gray-200 dark:border-gray-600 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-indigo-500 bg-white dark:bg-gray-800 dark:text-white dark:placeholder-gray-500"
                                />
                                <button
                                  onClick={() => handle_pay(cc, bal, false)}
                                  disabled={pay_saving === cc.id}
                                  className="text-xs font-semibold text-indigo-600 bg-indigo-50 dark:bg-indigo-900/30 px-2.5 py-1.5 rounded-lg disabled:opacity-50"
                                >
                                  Pay
                                </button>
                                <button
                                  onClick={() => handle_pay(cc, bal, true)}
                                  disabled={pay_saving === cc.id}
                                  className="text-xs font-semibold text-green-700 bg-green-50 dark:bg-green-900/20 px-2.5 py-1.5 rounded-lg disabled:opacity-50"
                                >
                                  Pay full
                                </button>
                              </div>
                            )}
                          </div>
                        ) : (
                          /* Prompt to enter new statement amount */
                          <div className="bg-amber-50 dark:bg-amber-900/30 border border-amber-200 rounded-xl px-3 py-2.5 space-y-2">
                            <p className="text-xs font-semibold text-amber-700">Enter last statement amount</p>
                            <p className="text-xs text-amber-600">Statement closed {last_close} · due {bill_due}</p>
                            <div className="flex gap-2 items-center">
                              <input
                                type="text"
                                inputMode="decimal"
                                value={stmt_input[cc.id] ?? ''}
                                onChange={e => set_stmt_input(prev => ({ ...prev, [cc.id]: e.target.value }))}
                                placeholder={`Bill amount (${settings.currencySymbol})`}
                                className="flex-1 text-sm border border-amber-200 rounded-lg px-2.5 py-1.5 focus:outline-none focus:ring-2 focus:ring-amber-400 bg-white dark:bg-gray-800 dark:text-white dark:placeholder-gray-500"
                              />
                              <button
                                onClick={() => handle_set_statement(cc, last_close)}
                                disabled={pay_saving === cc.id}
                                className="text-xs font-semibold text-amber-700 bg-amber-100 dark:bg-amber-900/30 px-2.5 py-1.5 rounded-lg disabled:opacity-50"
                              >
                                Set
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Current cycle (unbilled) */}
                        <div className="flex items-center justify-between bg-white dark:bg-gray-800 rounded-xl px-3 py-2.5">
                          <div>
                            <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">Current cycle</p>
                            <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">Closes {current_cycle_close}</p>
                          </div>
                          <p className={`text-sm font-bold ${unbilled_amount > 0 ? 'text-red-600' : 'text-gray-400 dark:text-gray-500'}`}>
                            {unbilled_amount > 0 ? fmt_currency(unbilled_amount, settings.currencySymbol) : 'Nil'}
                          </p>
                        </div>

                        {/* Available limit */}
                        {limit_num > 0 && (
                          <div>
                            <div className="flex justify-between text-xs mb-1">
                              <span className="text-gray-500 dark:text-gray-400">Available limit</span>
                              <span className={`font-medium ${util_pct >= 80 ? 'text-red-600' : util_pct >= 30 ? 'text-amber-600' : 'text-green-700'}`}>
                                {fmt_currency(available, settings.currencySymbol)} ({Math.round(util_pct)}% used)
                              </span>
                            </div>
                            <div className="h-1.5 bg-gray-200 dark:bg-gray-600 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${util_pct >= 80 ? 'bg-red-500' : util_pct >= 30 ? 'bg-amber-400' : 'bg-green-500'}`}
                                style={{ width: `${Math.min(100, util_pct)}%` }}
                              />
                            </div>
                          </div>
                        )}

                        {/* Active CardEMIs */}
                        {active_emis.length > 0 && (
                          <div>
                            <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-2">Active EMIs</p>
                            <div className="space-y-1">
                              {active_emis.map(emi => (
                                <div key={emi.id} className="flex items-center justify-between bg-white dark:bg-gray-800 rounded-xl px-3 py-2.5">
                                  <p className="text-sm text-gray-700 dark:text-gray-200">EMI · {emi.tenureMonths} months</p>
                                  <span className="text-sm font-semibold text-gray-700 dark:text-gray-200">
                                    {fmt_currency(parseFloat(emi.installmentAmount), settings.currencySymbol)}/mo
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Edit button */}
                        <button
                          onClick={() => { set_editing_account(cc); set_show_account_form(true) }}
                          className="w-full py-2 text-sm font-medium text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded-xl"
                        >
                          Edit card details
                        </button>
                      </div>
                    )}
                  </div>
                )
              }

              // Non-CC account
              return (
                <button
                  key={account.id}
                  onClick={() => { set_editing_account(account); set_show_account_form(true) }}
                  className="w-full bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700 p-4 text-left"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="text-sm font-semibold text-gray-900 dark:text-white">{account.name}</p>
                      <p className="text-xs text-gray-400 dark:text-gray-500 capitalize mt-0.5">{account.type}</p>
                    </div>
                    <p className={`text-lg font-bold ${bal >= 0 ? 'text-green-700' : 'text-red-600'}`}>
                      {fmt_currency(bal, settings.currencySymbol)}
                    </p>
                  </div>
                </button>
              )
            }

            const groups: Array<{ label: string; items: (Account | CreditCard)[] }> = [
              { label: 'Bank',         items: bank_accs },
              { label: 'Credit cards', items: cc_accs   },
              { label: 'Cash',         items: cash_accs },
            ].filter(g => g.items.length > 0)

            return (
              <div className="space-y-5">
                {groups.map(({ label, items }) => (
                  <div key={label}>
                    <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-2 px-1">
                      {label}
                    </p>
                    <div className="space-y-3">{items.map(render_account)}</div>
                  </div>
                ))}
              </div>
            )
          })()}
        </div>
      )}
      </>
      )}
    </div>
  )
}
