import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { format, addMonths, addDays } from 'date-fns'
import { newRecord } from '../lib/db'
import {
  list_accounts, delete_account, compute_all_balances,
  list_loans, delete_loan,
  list_fds, delete_fd,
  list_rds, delete_rd, save_rd,
  list_income_sources, delete_income_source,
  list_investments, delete_investment,
  list_bills, delete_bill, save_bill,
  list_insurances, delete_insurance, save_insurance,
  list_subscriptions, delete_subscription, save_subscription,
  save_transaction,
} from '../lib/money'
import {
  loan_amortize, fd_maturity_date, fd_net_maturity,
  rd_maturity_date, rd_net_maturity,
} from '../lib/finance'
import { AccountForm } from '../components/AccountForm'
import { LoanForm } from '../components/LoanForm'
import { FDForm } from '../components/FDForm'
import { RDForm } from '../components/RDForm'
import { IncomeSourceForm } from '../components/IncomeSourceForm'
import { InvestmentForm } from '../components/InvestmentForm'
import { BillForm } from '../components/BillForm'
import { InsuranceForm } from '../components/InsuranceForm'
import { SubscriptionForm } from '../components/SubscriptionForm'
import { useSyncRefresh } from '../hooks/useSyncRefresh'
import { SyncIndicator } from '../components/SyncIndicator'
import { fmt_currency } from '../lib/settings'
import { useSettings } from '../hooks/useSettings'
import type {
  Account, CreditCard, Loan, FD, RD,
  IncomeSource, Investment, Bill, Transaction,
  Insurance, Subscription,
} from '../lib/types'

type FinOpenForm =
  | { kind: 'account'; initial: Account | CreditCard | null }
  | { kind: 'loan'; initial: Loan | null }
  | { kind: 'fd'; initial: FD | null }
  | { kind: 'rd'; initial: RD | null }
  | { kind: 'income_source'; initial: IncomeSource | null }
  | { kind: 'investment'; initial: Investment | null }
  | { kind: 'bill'; initial: Bill | null }
  | { kind: 'insurance'; initial: Insurance | null }
  | { kind: 'subscription'; initial: Subscription | null }
  | null

function loan_remaining(loan: Loan): { balance: string; months_left: number } {
  const rows = loan_amortize(loan)
  const today = format(new Date(), 'yyyy-MM-dd')
  const paid = rows.filter(r => r.date <= today)
  const remaining = rows.filter(r => r.date > today)
  const last = paid[paid.length - 1]
  return {
    balance: last ? last.closing_balance.toFixed(0) : loan.principal,
    months_left: remaining.length,
  }
}

export function FinanceProfilePage() {
  const settings     = useSettings()
  const navigate     = useNavigate()
  const refresh_key  = useSyncRefresh()

  const [fin_accounts,       set_fin_accounts]       = useState<(Account | CreditCard)[]>([])
  const [fin_balances,       set_fin_balances]       = useState<Record<string, number>>({})
  const [fin_loans,          set_fin_loans]          = useState<Loan[]>([])
  const [fin_fds,            set_fin_fds]            = useState<FD[]>([])
  const [fin_rds,            set_fin_rds]            = useState<RD[]>([])
  const [fin_income_sources, set_fin_income_sources] = useState<IncomeSource[]>([])
  const [fin_investments,    set_fin_investments]    = useState<Investment[]>([])
  const [fin_bills,          set_fin_bills]          = useState<Bill[]>([])
  const [fin_insurances,     set_fin_insurances]     = useState<Insurance[]>([])
  const [fin_subscriptions,  set_fin_subscriptions]  = useState<Subscription[]>([])
  const [fin_loading,        set_fin_loading]        = useState(true)
  const [fin_error,          set_fin_error]          = useState<string | null>(null)
  const [fin_form,           set_fin_form]           = useState<FinOpenForm>(null)
  const [advancing_id,       set_advancing_id]       = useState<string | null>(null)
  const [pick_account_for,   set_pick_account_for]   = useState<
    | { type: 'bill';  bill: Bill }
    | { type: 'loan';  loan: Loan }
    | null
  >(null)

  useEffect(() => { load_finance() }, [refresh_key])

  async function load_finance() {
    set_fin_loading(true)
    set_fin_error(null)
    try {
      const [acc, bal, ln, fd_list, rd_list, src_list, inv_list, bill_list, ins_list, sub_list] = await Promise.all([
        list_accounts(),
        compute_all_balances(),
        list_loans(),
        list_fds(),
        list_rds(),
        list_income_sources(),
        list_investments(),
        list_bills(),
        list_insurances(),
        list_subscriptions(),
      ])
      set_fin_accounts(acc)
      set_fin_balances(bal)
      set_fin_loans(ln)
      set_fin_fds(fd_list)
      set_fin_rds(rd_list)
      set_fin_income_sources(src_list)
      set_fin_investments(inv_list)
      set_fin_bills(bill_list)
      set_fin_insurances(ins_list)
      set_fin_subscriptions(sub_list)
    } catch (e) {
      set_fin_error(e instanceof Error ? e.message : 'Failed to load financial data.')
    } finally {
      set_fin_loading(false)
    }
  }

  const INS_FREQ_MONTHS: Record<string, number> = { monthly: 1, quarterly: 3, half_yearly: 6, annual: 12 }

  async function handle_advance_insurance(ins: Insurance) {
    set_advancing_id(ins.id)
    try {
      const step = INS_FREQ_MONTHS[ins.frequency] ?? 12
      const next = addMonths(new Date(ins.nextDueDate + 'T12:00:00'), step)
      await save_insurance({ ...ins, nextDueDate: format(next, 'yyyy-MM-dd'), updatedAt: new Date().toISOString() })
      await load_finance()
    } finally {
      set_advancing_id(null)
    }
  }

  async function handle_advance_subscription(sub: Subscription) {
    set_advancing_id(sub.id)
    try {
      const base = new Date(sub.renewalDate + 'T12:00:00')
      let next: Date
      if      (sub.cycle === 'weekly')    next = addDays(base, 7)
      else if (sub.cycle === 'quarterly') next = addMonths(base, 3)
      else if (sub.cycle === 'annual')    next = addMonths(base, 12)
      else                                next = addMonths(base, 1)
      await save_subscription({ ...sub, renewalDate: format(next, 'yyyy-MM-dd'), updatedAt: new Date().toISOString() })
      await load_finance()
    } finally {
      set_advancing_id(null)
    }
  }

  function make_tx_fields(
    account_id: string,
    amount: string,
    note: string,
    category: string,
  ): Omit<Transaction, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'schemaVersion'> {
    return {
      date:                  format(new Date(), 'yyyy-MM-dd'),
      amount,
      type:                  'expense',
      category,
      tags:                  [],
      paymentMethod:         null,
      accountId:             account_id,
      toAccountId:           null,
      note,
      attachment:            null,
      recurringId:           null,
      emiId:                 null,
      originalTransactionId: null,
      reimbursable:          false,
      taxTag:                null,
    }
  }

  async function handle_mark_bill_paid(bill: Bill) {
    if (!bill.accountId) {
      set_pick_account_for({ type: 'bill', bill })
      return
    }
    await do_mark_bill_paid(bill, bill.accountId)
  }

  async function do_mark_bill_paid(bill: Bill, account_id: string | null) {
    const ym = format(new Date(), 'yyyy-MM')
    const existing = bill.monthlyStatus ?? []
    const updated: Bill = {
      ...bill,
      monthlyStatus: [
        ...existing.filter(s => s.yearMonth !== ym),
        { yearMonth: ym, paid: true, paidDate: format(new Date(), 'yyyy-MM-dd') },
      ],
    }
    await save_bill(updated)
    if (account_id) {
      await save_transaction(newRecord<Transaction>(
        make_tx_fields(account_id, bill.amount, bill.name, 'Bills'),
      ))
    }
    load_finance()
  }

  async function handle_log_loan_emi(loan: Loan) {
    if (!loan.payingAccountId) {
      set_pick_account_for({ type: 'loan', loan })
      return
    }
    await do_log_loan_emi(loan, loan.payingAccountId)
  }

  async function do_log_loan_emi(loan: Loan, account_id: string) {
    set_advancing_id(loan.id)
    try {
      await save_transaction(newRecord<Transaction>(
        make_tx_fields(account_id, loan.emiAmount, `${loan.name} EMI`, 'Bills'),
      ))
    } finally {
      set_advancing_id(null)
    }
  }

  async function confirm_pick_account(account_id: string | null) {
    const pending = pick_account_for
    set_pick_account_for(null)
    if (!pending) return
    if (pending.type === 'bill') {
      await do_mark_bill_paid(pending.bill, account_id)
    } else {
      if (account_id) await do_log_loan_emi(pending.loan, account_id)
    }
  }

  async function handle_log_rd_installment(rd: RD) {
    if (!rd.debitAccountId) return
    const next = rd.installments.find(i => i.status === 'scheduled' || i.status === 'shifted')
    if (!next) return
    set_advancing_id(rd.id)
    try {
      const updated_rd: RD = {
        ...rd,
        installments: rd.installments.map(i =>
          i.date === next.date ? { ...i, status: 'paid' as const } : i,
        ),
        updatedAt: new Date().toISOString(),
      }
      await save_rd(updated_rd)
      await save_transaction(newRecord<Transaction>(
        make_tx_fields(rd.debitAccountId, rd.monthlyInstallment, `${rd.name} installment`, 'Investment'),
      ))
      await load_finance()
    } finally {
      set_advancing_id(null)
    }
  }

  async function handle_log_sip(inv: Investment) {
    if (!inv.accountId || !inv.monthlyAmount) return
    set_advancing_id(inv.id)
    try {
      await save_transaction(newRecord<Transaction>(
        make_tx_fields(inv.accountId, inv.monthlyAmount, `${inv.name} SIP`, 'Investment'),
      ))
    } finally {
      set_advancing_id(null)
    }
  }

  // Form overlays — render as full-screen before the page content
  if (fin_form) {
    if (fin_form.kind === 'account') {
      const target = fin_form.initial
      return (
        <AccountForm
          initial={target}
          onSave={() => { set_fin_form(null); load_finance() }}
          onClose={() => set_fin_form(null)}
          onDelete={target ? async () => {
            await delete_account(target.id)
            set_fin_form(null)
            load_finance()
          } : undefined}
        />
      )
    }
    if (fin_form.kind === 'loan') {
      const target = fin_form.initial
      return (
        <LoanForm
          initial={target}
          onSave={() => { set_fin_form(null); load_finance() }}
          onClose={() => set_fin_form(null)}
          onDelete={target ? async () => {
            await delete_loan(target.id)
            set_fin_form(null)
            load_finance()
          } : undefined}
        />
      )
    }
    if (fin_form.kind === 'fd') {
      const target = fin_form.initial
      return (
        <FDForm
          initial={target}
          onSave={() => { set_fin_form(null); load_finance() }}
          onClose={() => set_fin_form(null)}
          onDelete={target ? async () => {
            await delete_fd(target.id)
            set_fin_form(null)
            load_finance()
          } : undefined}
        />
      )
    }
    if (fin_form.kind === 'rd') {
      const target = fin_form.initial
      return (
        <RDForm
          initial={target}
          onSave={() => { set_fin_form(null); load_finance() }}
          onClose={() => set_fin_form(null)}
          onDelete={target ? async () => {
            await delete_rd(target.id)
            set_fin_form(null)
            load_finance()
          } : undefined}
        />
      )
    }
    if (fin_form.kind === 'income_source') {
      const target = fin_form.initial
      return (
        <IncomeSourceForm
          initial={target}
          onSave={() => { set_fin_form(null); load_finance() }}
          onClose={() => set_fin_form(null)}
          onDelete={target ? async () => {
            await delete_income_source(target.id)
            set_fin_form(null)
            load_finance()
          } : undefined}
        />
      )
    }
    if (fin_form.kind === 'investment') {
      const target = fin_form.initial
      return (
        <InvestmentForm
          initial={target}
          onSave={() => { set_fin_form(null); load_finance() }}
          onClose={() => set_fin_form(null)}
          onDelete={target ? async () => {
            await delete_investment(target.id)
            set_fin_form(null)
            load_finance()
          } : undefined}
        />
      )
    }
    if (fin_form.kind === 'bill') {
      const target = fin_form.initial
      return (
        <BillForm
          initial={target}
          onSave={() => { set_fin_form(null); load_finance() }}
          onClose={() => set_fin_form(null)}
          onDelete={target ? async () => {
            await delete_bill(target.id)
            set_fin_form(null)
            load_finance()
          } : undefined}
        />
      )
    }
    if (fin_form.kind === 'insurance') {
      const target = fin_form.initial
      return (
        <InsuranceForm
          initial={target}
          onSave={() => { set_fin_form(null); load_finance() }}
          onClose={() => set_fin_form(null)}
          onDelete={target ? async () => {
            await delete_insurance(target.id)
            set_fin_form(null)
            load_finance()
          } : undefined}
        />
      )
    }
    if (fin_form.kind === 'subscription') {
      const target = fin_form.initial
      return (
        <SubscriptionForm
          initial={target}
          onSave={() => { set_fin_form(null); load_finance() }}
          onClose={() => set_fin_form(null)}
          onDelete={target ? async () => {
            await delete_subscription(target.id)
            set_fin_form(null)
            load_finance()
          } : undefined}
        />
      )
    }
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-4 pt-4 pb-2 flex items-center gap-3">
        <button
          onClick={() => navigate('/profile')}
          className="text-indigo-600 text-sm font-medium"
        >
          ← Back
        </button>
        <h1 className="text-xl font-semibold text-gray-900 dark:text-white flex-1">Finance</h1>
        <SyncIndicator />
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-24 space-y-4">
        {fin_error && (
          <div className="p-3 bg-red-50 dark:bg-red-900/30 rounded-xl flex items-center justify-between gap-3">
            <p className="text-xs text-red-600 dark:text-red-400">{fin_error}</p>
            <button onClick={() => void load_finance()} className="text-xs text-red-600 dark:text-red-400 font-medium underline shrink-0">Retry</button>
          </div>
        )}

        {fin_loading ? (
          <div className="py-6 flex justify-center">
            <div className="w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <>
            {/* Accounts */}
            <FinSubSection
              title="Accounts"
              onAdd={() => set_fin_form({ kind: 'account', initial: null })}
              add_label="Add account"
            >
              {fin_accounts.length === 0 ? (
                <p className="text-xs text-gray-400 dark:text-gray-500 py-1">No accounts added.</p>
              ) : fin_accounts.map(a => {
                const bal = fin_balances[a.id] ?? 0
                const is_cc = a.type === 'credit_card'
                const cc = a as CreditCard
                return (
                  <div key={a.id} className="flex items-center justify-between py-2 border-b border-gray-50 dark:border-gray-700 last:border-0">
                    <div>
                      <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{a.name}</p>
                      <p className="text-xs text-gray-400 dark:text-gray-500">{is_cc ? 'Credit card' : a.type}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        {is_cc ? (
                          <>
                            <p className={`text-sm font-semibold ${bal > 0 ? 'text-orange-600' : 'text-gray-500 dark:text-gray-400'}`}>
                              {bal > 0 ? `${fmt_currency(bal, settings.currencySymbol)} owed` : 'No outstanding'}
                            </p>
                            {cc.creditLimit && (
                              <p className="text-xs text-gray-400 dark:text-gray-500">Limit {fmt_currency(parseFloat(cc.creditLimit), settings.currencySymbol)}</p>
                            )}
                          </>
                        ) : (
                          <p className={`text-sm font-semibold ${bal >= 0 ? 'text-green-700' : 'text-red-600'}`}>
                            {fmt_currency(bal, settings.currencySymbol)}
                          </p>
                        )}
                      </div>
                      <button
                        onClick={() => set_fin_form({ kind: 'account', initial: a })}
                        className="text-xs text-indigo-600"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                )
              })}
            </FinSubSection>

            {/* Loans */}
            <FinSubSection
              title="Loans"
              onAdd={() => set_fin_form({ kind: 'loan', initial: null })}
              add_label="Add loan"
              tinted
            >
              {fin_loans.length === 0 ? (
                <p className="text-xs text-gray-400 dark:text-gray-500 py-1">No loans added.</p>
              ) : fin_loans.map(l => {
                const { balance, months_left } = loan_remaining(l)
                return (
                  <div key={l.id} className="flex items-center justify-between py-2 border-b border-gray-50 dark:border-gray-700 last:border-0">
                    <div>
                      <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{l.name}</p>
                      <p className="text-xs text-gray-400 dark:text-gray-500">{l.lender} · {months_left}m left</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">{fmt_currency(parseFloat(balance), settings.currencySymbol)}</p>
                        <p className="text-xs text-gray-400 dark:text-gray-500">EMI {fmt_currency(parseFloat(l.emiAmount), settings.currencySymbol)}/mo</p>
                      </div>
                      {l.payingAccountId && (
                        <button
                          onClick={() => void handle_log_loan_emi(l)}
                          disabled={advancing_id === l.id}
                          className="text-xs text-green-600 disabled:opacity-50"
                        >
                          {advancing_id === l.id ? '…' : 'Log EMI'}
                        </button>
                      )}
                      <button
                        onClick={() => set_fin_form({ kind: 'loan', initial: l })}
                        className="text-xs text-indigo-600"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                )
              })}
            </FinSubSection>

            {/* Fixed Deposits */}
            <FinSubSection
              title="Fixed Deposits"
              onAdd={() => set_fin_form({ kind: 'fd', initial: null })}
              add_label="Add FD"
            >
              {fin_fds.length === 0 ? (
                <p className="text-xs text-gray-400 dark:text-gray-500 py-1">No FDs added.</p>
              ) : fin_fds.map(f => {
                const mat_date = fd_maturity_date(f)
                const net = fd_net_maturity(f)
                return (
                  <div key={f.id} className="flex items-center justify-between py-2 border-b border-gray-50 dark:border-gray-700 last:border-0">
                    <div>
                      <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{f.name}</p>
                      <p className="text-xs text-gray-400 dark:text-gray-500">{f.bank} · matures {format(new Date(mat_date + 'T12:00:00'), 'd MMM yyyy')}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">{fmt_currency(parseFloat(net.toFixed(0)), settings.currencySymbol)}</p>
                        <p className="text-xs text-gray-400 dark:text-gray-500">Principal {fmt_currency(parseFloat(f.principal), settings.currencySymbol)}</p>
                      </div>
                      <button
                        onClick={() => set_fin_form({ kind: 'fd', initial: f })}
                        className="text-xs text-indigo-600"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                )
              })}
            </FinSubSection>

            {/* Recurring Deposits */}
            <FinSubSection
              title="Recurring Deposits"
              onAdd={() => set_fin_form({ kind: 'rd', initial: null })}
              add_label="Add RD"
              tinted
            >
              {fin_rds.length === 0 ? (
                <p className="text-xs text-gray-400 dark:text-gray-500 py-1">No RDs added.</p>
              ) : fin_rds.map(r => {
                const mat_date = rd_maturity_date(r)
                const net = rd_net_maturity(r)
                const paid_count = r.installments.filter(i => i.status === 'paid').length
                return (
                  <div key={r.id} className="flex items-center justify-between py-2 border-b border-gray-50 dark:border-gray-700 last:border-0">
                    <div>
                      <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{r.name}</p>
                      <p className="text-xs text-gray-400 dark:text-gray-500">{r.bank} · {paid_count}/{r.tenureMonths} paid · matures {format(new Date(mat_date + 'T12:00:00'), 'd MMM yyyy')}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">{fmt_currency(parseFloat(net.toFixed(0)), settings.currencySymbol)}</p>
                        <p className="text-xs text-gray-400 dark:text-gray-500">{fmt_currency(parseFloat(r.monthlyInstallment), settings.currencySymbol)}/mo</p>
                      </div>
                      {r.debitAccountId && r.installments.some(i => i.status === 'scheduled' || i.status === 'shifted') && (
                        <button
                          onClick={() => void handle_log_rd_installment(r)}
                          disabled={advancing_id === r.id}
                          className="text-xs text-green-600 disabled:opacity-50"
                        >
                          {advancing_id === r.id ? '…' : 'Log'}
                        </button>
                      )}
                      <button
                        onClick={() => set_fin_form({ kind: 'rd', initial: r })}
                        className="text-xs text-indigo-600"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                )
              })}
            </FinSubSection>

            {/* Income Sources */}
            <FinSubSection
              title="Income Sources"
              onAdd={() => set_fin_form({ kind: 'income_source', initial: null })}
              add_label="Add source"
            >
              {fin_income_sources.length === 0 ? (
                <p className="text-xs text-gray-400 dark:text-gray-500 py-1">No income sources added.</p>
              ) : fin_income_sources.map(src => {
                const day_match = src.rruleString.match(/BYMONTHDAY=(\d+)/)
                const day = day_match ? day_match[1] : '?'
                return (
                  <div key={src.id} className="flex items-center justify-between py-2 border-b border-gray-50 dark:border-gray-700 last:border-0">
                    <div>
                      <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{src.name}</p>
                      <p className="text-xs text-gray-400 dark:text-gray-500 capitalize">{src.type} · day {day} of month</p>
                    </div>
                    <div className="flex items-center gap-3">
                      {src.type === 'fixed' && (
                        <p className="text-sm font-semibold text-green-700">{fmt_currency(parseFloat(src.expectedAmount), settings.currencySymbol)}</p>
                      )}
                      <button
                        onClick={() => set_fin_form({ kind: 'income_source', initial: src })}
                        className="text-xs text-indigo-600"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                )
              })}
            </FinSubSection>

            {/* Investments */}
            <FinSubSection
              title="Investments"
              onAdd={() => set_fin_form({ kind: 'investment', initial: null })}
              add_label="Add investment"
              tinted
            >
              {fin_investments.length === 0 ? (
                <p className="text-xs text-gray-400 dark:text-gray-500 py-1">No investments added.</p>
              ) : fin_investments.map(inv => {
                const inv_amt = parseFloat(inv.invested)
                const cur_amt = parseFloat(inv.currentValue)
                const gain_pct = inv_amt > 0 ? ((cur_amt - inv_amt) / inv_amt) * 100 : 0
                const type_labels: Record<string, string> = {
                  sip: 'SIP', mutual_fund: 'MF', stock: 'Stock', other: 'Other',
                }
                return (
                  <div key={inv.id} className="flex items-center justify-between py-2 border-b border-gray-50 dark:border-gray-700 last:border-0">
                    <div>
                      <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{inv.name}</p>
                      <p className="text-xs text-gray-400 dark:text-gray-500">
                        {type_labels[inv.type] ?? inv.type}
                        {inv.monthlyAmount ? ` · ${fmt_currency(parseFloat(inv.monthlyAmount), settings.currencySymbol)}/mo` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">{fmt_currency(cur_amt, settings.currencySymbol)}</p>
                        <p className={`text-xs font-medium ${gain_pct >= 0 ? 'text-green-600' : 'text-red-500'}`}>
                          {gain_pct >= 0 ? '+' : ''}{gain_pct.toFixed(1)}%
                        </p>
                      </div>
                      {inv.type === 'sip' && inv.accountId && inv.monthlyAmount && (
                        <button
                          onClick={() => void handle_log_sip(inv)}
                          disabled={advancing_id === inv.id}
                          className="text-xs text-green-600 disabled:opacity-50"
                        >
                          {advancing_id === inv.id ? '…' : 'Log SIP'}
                        </button>
                      )}
                      <button
                        onClick={() => set_fin_form({ kind: 'investment', initial: inv })}
                        className="text-xs text-indigo-600"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                )
              })}
            </FinSubSection>

            {/* Bills */}
            <FinSubSection
              title="Bills"
              onAdd={() => set_fin_form({ kind: 'bill', initial: null })}
              add_label="Add bill"
            >
              {fin_bills.length === 0 ? (
                <p className="text-xs text-gray-400 dark:text-gray-500 py-1">No bills added.</p>
              ) : fin_bills.map(bill => {
                const ym = format(new Date(), 'yyyy-MM')
                const is_paid = bill.monthlyStatus?.some(s => s.yearMonth === ym && s.paid) ?? false
                const cycle_label = bill.cycle === 'custom'
                  ? `Every ${bill.customDays ?? '?'}d`
                  : bill.cycle === 'quarterly' ? 'Quarterly'
                  : bill.cycle === 'half_yearly' ? 'Half-yearly'
                  : bill.cycle === 'yearly' ? 'Yearly'
                  : `Due day ${bill.dueDay}`
                return (
                  <div key={bill.id} className="flex items-center justify-between py-2 border-b border-gray-50 dark:border-gray-700 last:border-0">
                    <div>
                      <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{bill.name}</p>
                      <p className="text-xs text-gray-400 dark:text-gray-500">
                        {cycle_label}{bill.autoDebit ? ' · auto-debit' : ''}
                        {bill.isEstimated ? ' · est.' : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <p className="text-sm font-semibold text-gray-700 dark:text-gray-200">{fmt_currency(parseFloat(bill.amount), settings.currencySymbol)}</p>
                        {bill.cycle !== 'custom' && (is_paid ? (
                          <p className="text-xs text-green-600 font-medium">Paid ✓</p>
                        ) : (
                          <button
                            onClick={() => void handle_mark_bill_paid(bill)}
                            className="text-xs text-indigo-600 font-medium"
                          >
                            Mark paid
                          </button>
                        ))}
                      </div>
                      <button
                        onClick={() => set_fin_form({ kind: 'bill', initial: bill })}
                        className="text-xs text-indigo-600"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                )
              })}
            </FinSubSection>

            {/* Insurance */}
            <FinSubSection
              title="Insurance"
              onAdd={() => set_fin_form({ kind: 'insurance', initial: null })}
              add_label="Add insurance"
              tinted
            >
              {fin_insurances.length === 0 ? (
                <p className="text-xs text-gray-400 dark:text-gray-500 py-1">No insurance added.</p>
              ) : fin_insurances.map(ins => (
                <div key={ins.id} className="flex items-center justify-between py-2 border-b border-gray-50 dark:border-gray-700 last:border-0">
                  <div>
                    <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{ins.name}</p>
                    <p className="text-xs text-gray-400 dark:text-gray-500 capitalize">
                      {ins.insType}{ins.provider ? ` · ${ins.provider}` : ''} · {ins.frequency}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <p className="text-sm font-semibold text-gray-700 dark:text-gray-200">{fmt_currency(parseFloat(ins.premium), settings.currencySymbol)}</p>
                      <p className="text-xs text-gray-400 dark:text-gray-500">
                        Due {format(new Date(ins.nextDueDate + 'T12:00:00'), 'd MMM')}
                      </p>
                    </div>
                    <button
                      onClick={() => void handle_advance_insurance(ins)}
                      disabled={advancing_id === ins.id}
                      className="text-xs text-cyan-600 disabled:opacity-50"
                    >
                      {advancing_id === ins.id ? '…' : 'Renew'}
                    </button>
                    <button
                      onClick={() => set_fin_form({ kind: 'insurance', initial: ins })}
                      className="text-xs text-indigo-600"
                    >
                      Edit
                    </button>
                  </div>
                </div>
              ))}
            </FinSubSection>

            {/* Subscriptions */}
            <FinSubSection
              title="Subscriptions"
              onAdd={() => set_fin_form({ kind: 'subscription', initial: null })}
              add_label="Add subscription"
            >
              {fin_subscriptions.length === 0 ? (
                <p className="text-xs text-gray-400 dark:text-gray-500 py-1">No subscriptions added.</p>
              ) : fin_subscriptions.map(sub => (
                <div key={sub.id} className="flex items-center justify-between py-2 border-b border-gray-50 dark:border-gray-700 last:border-0">
                  <div>
                    <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{sub.name}</p>
                    <p className="text-xs text-gray-400 dark:text-gray-500 capitalize">{sub.cycle}</p>
                  </div>
                  <div className="flex items-center gap-3">
                    <div className="text-right">
                      <p className="text-sm font-semibold text-gray-700 dark:text-gray-200">{fmt_currency(parseFloat(sub.amount), settings.currencySymbol)}</p>
                      <p className="text-xs text-gray-400 dark:text-gray-500">
                        Renews {format(new Date(sub.renewalDate + 'T12:00:00'), 'd MMM')}
                      </p>
                    </div>
                    <button
                      onClick={() => void handle_advance_subscription(sub)}
                      disabled={advancing_id === sub.id}
                      className="text-xs text-cyan-600 disabled:opacity-50"
                    >
                      {advancing_id === sub.id ? '…' : 'Renew'}
                    </button>
                    <button
                      onClick={() => set_fin_form({ kind: 'subscription', initial: sub })}
                      className="text-xs text-indigo-600"
                    >
                      Edit
                    </button>
                  </div>
                </div>
              ))}
            </FinSubSection>
          </>
        )}
      </div>

      {/* Account picker — shown when marking a bill paid or logging EMI with no account set */}
      {pick_account_for && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end">
          <div className="absolute inset-0 bg-black/40" onClick={() => set_pick_account_for(null)} />
          <div className="relative bg-white dark:bg-gray-900 rounded-t-2xl px-4 pt-4 pb-8 space-y-3">
            <p className="text-sm font-semibold text-gray-800 dark:text-gray-100">
              Which account was this paid from?
            </p>
            <div className="space-y-1.5">
              {fin_accounts.filter(a => !a.deletedAt).map(acc => (
                <button
                  key={acc.id}
                  onClick={() => void confirm_pick_account(acc.id)}
                  className="w-full text-left px-3 py-2.5 rounded-xl text-sm text-gray-700 dark:text-gray-200 bg-gray-50 dark:bg-gray-800 hover:bg-gray-100 dark:hover:bg-gray-700"
                >
                  {acc.name}
                </button>
              ))}
            </div>
            <button
              onClick={() => void confirm_pick_account(null)}
              className="w-full text-center text-sm text-gray-400 dark:text-gray-500 py-1"
            >
              Skip — don't log a transaction
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

function FinSubSection({
  title,
  onAdd,
  add_label,
  tinted = false,
  children,
}: {
  title: string
  onAdd: () => void
  add_label: string
  tinted?: boolean
  children: React.ReactNode
}) {
  return (
    <div className={`rounded-xl px-3 py-2.5 border border-gray-100 dark:border-gray-700 shadow-sm bg-white dark:bg-gray-900 ${tinted ? 'bg-gray-50 dark:bg-gray-800/60' : ''}`}>
      <div className="flex items-center justify-between mb-1.5">
        <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">{title}</p>
        <button onClick={onAdd} className="text-xs font-medium text-indigo-600">
          + {add_label}
        </button>
      </div>
      {children}
    </div>
  )
}
