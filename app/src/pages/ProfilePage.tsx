import { useState, useEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { format, addMonths, addDays } from 'date-fns'
import { downloadBackup, importData } from '../lib/backup'
import { save_event_local } from '../lib/calendar'
import { newRecord } from '../lib/db'
import { parse_ics, type IcsImportEvent } from '../lib/ics_import'
import {
  sign_out, generate_invite, list_invites, list_members,
  get_local_name, update_profile_name, withdraw_invite, remove_member,
} from '../lib/auth'
import { loadDemoData, clearDemoData, hasDemoData } from '../lib/demo'
import { useAuth } from '../contexts/AuthContext'
import {
  list_accounts, delete_account, compute_all_balances,
  list_loans, delete_loan, save_loan,
  list_fds, delete_fd,
  list_rds, delete_rd, save_rd,
  list_income_sources, delete_income_source,
  list_investments, delete_investment,
  list_bills, delete_bill, save_bill,
  list_insurances, delete_insurance, save_insurance,
  list_subscriptions, delete_subscription, save_subscription,
  list_yearly_expenses, delete_yearly_expense,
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
import { SetupWizard } from '../components/SetupWizard'
import { IncomeSourceForm } from '../components/IncomeSourceForm'
import { InvestmentForm } from '../components/InvestmentForm'
import { BillForm } from '../components/BillForm'
import { InsuranceForm } from '../components/InsuranceForm'
import { SubscriptionForm } from '../components/SubscriptionForm'
import { YearlyExpenseForm } from '../components/YearlyExpenseForm'
import { useSyncRefresh } from '../hooks/useSyncRefresh'
import { useSyncStats } from '../hooks/useSyncStats'
import { SyncIndicator } from '../components/SyncIndicator'
import { enqueue_all_local_data } from '../lib/outbox'
import { fmt_currency, time_ago } from '../lib/settings'
import { useSettings } from '../hooks/useSettings'
import type {
  InviteRecord, MemberPublicProfile, Account, CreditCard, Loan, FD, RD,
  IncomeSource, Investment, Bill, CalendarEvent, Transaction,
  Insurance, Subscription, YearlyExpense,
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
  | { kind: 'yearly_expense'; initial: YearlyExpense | null }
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



export function ProfilePage() {
  const settings = useSettings()
  const { data_key, display_name, uid, set_display_name } = useAuth()
  const refresh_key = useSyncRefresh()
  const sync_stats  = useSyncStats()

  const [push_loading, set_push_loading] = useState(false)
  const [push_msg,     set_push_msg]     = useState('')

  const shown_name = display_name || get_local_name()

  const [editing_name, set_editing_name] = useState(!shown_name)
  const [name_input, set_name_input] = useState(shown_name ?? '')
  const [name_saving, set_name_saving] = useState(false)
  const [name_error, set_name_error] = useState('')

  const [invite_url, set_invite_url] = useState('')
  const [invite_loading, set_invite_loading] = useState(false)
  const [invite_copied, set_invite_copied] = useState(false)

  const [members, set_members] = useState<MemberPublicProfile[] | null>(null)
  const [invites, set_invites] = useState<InviteRecord[] | null>(null)
  const [admin_uid, set_admin_uid] = useState<string>('')
  const [members_loading, set_members_loading] = useState(true)
  const [removing_uid, set_removing_uid] = useState<string | null>(null)

  const [signing_out, set_signing_out] = useState(false)
  const [sign_out_error, set_sign_out_error] = useState('')

  const file_input_ref = useRef<HTMLInputElement>(null)
  const [import_loading, set_import_loading] = useState(false)
  const [import_msg, set_import_msg] = useState('')

  const ics_input_ref = useRef<HTMLInputElement>(null)
  const [ics_events,       set_ics_events]       = useState<IcsImportEvent[]>([])
  const [show_ics_modal,   set_show_ics_modal]   = useState(false)
  const [ics_selected,     set_ics_selected]     = useState<Set<string>>(new Set())
  const [ics_loading,      set_ics_loading]      = useState(false)

  const [demo_loading, set_demo_loading] = useState(false)
  const [demo_msg,     set_demo_msg]     = useState('')
  const [has_demo,     set_has_demo]     = useState(false)

  // Finance section state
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
  const [fin_yearly_expenses,set_fin_yearly_expenses]= useState<YearlyExpense[]>([])
  const [fin_loading,        set_fin_loading]        = useState(true)
  const [fin_error,          set_fin_error]          = useState<string | null>(null)
  const [fin_form,           set_fin_form]           = useState<FinOpenForm>(null)
  const [advancing_id,       set_advancing_id]       = useState<string | null>(null)
  const [show_wizard,        set_show_wizard]        = useState(false)

  const is_admin = !!uid && uid === admin_uid

  useEffect(() => {
    set_members_loading(true)
    Promise.all([list_members(), list_invites()])
      .then(([{ members: mem, admin_uid: adm }, inv]) => {
        set_members(mem)
        set_admin_uid(adm)
        set_invites(inv)
      })
      .catch(() => { set_members([]); set_admin_uid(''); set_invites([]) })
      .finally(() => set_members_loading(false))
  }, [])

  useEffect(() => {
    load_finance()
    hasDemoData().then(set_has_demo)
  }, [refresh_key])

  async function load_finance() {
    set_fin_loading(true)
    set_fin_error(null)
    try {
      const [acc, bal, ln, fd_list, rd_list, src_list, inv_list, bill_list, ins_list, sub_list, ye_list] = await Promise.all([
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
        list_yearly_expenses(),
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
      set_fin_yearly_expenses(ye_list)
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

  // ── Transaction-logging helpers ───────────────────────────────────────────────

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
    if (bill.accountId) {
      await save_transaction(newRecord<Transaction>(
        make_tx_fields(bill.accountId, bill.amount, bill.name, 'Bills'),
      ))
    }
    load_finance()
  }

  async function handle_log_loan_emi(loan: Loan) {
    if (!loan.payingAccountId) return
    set_advancing_id(loan.id)
    try {
      await save_transaction(newRecord<Transaction>(
        make_tx_fields(loan.payingAccountId, loan.emiAmount, `${loan.name} EMI`, 'Bills'),
      ))
    } finally {
      set_advancing_id(null)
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

  async function handle_save_name() {
    if (name_input.trim().length < 2) {
      set_name_error('Name must be at least 2 characters.')
      return
    }
    if (!uid || !data_key) return
    set_name_saving(true)
    set_name_error('')
    try {
      await update_profile_name(name_input.trim(), uid, data_key)
      set_display_name(name_input.trim())
      set_editing_name(false)
      list_members().then(({ members: mem, admin_uid: adm }) => {
        set_members(mem); set_admin_uid(adm)
      }).catch(() => undefined)
    } catch (e) {
      set_name_error(e instanceof Error ? e.message : 'Failed to save.')
    } finally {
      set_name_saving(false)
    }
  }

  async function handle_push_all() {
    set_push_loading(true)
    set_push_msg('')
    try {
      const count = await enqueue_all_local_data()
      set_push_msg(`${count} items queued — syncing now`)
      setTimeout(() => set_push_msg(''), 6000)
    } catch {
      set_push_msg('Failed to queue — please try again')
    } finally {
      set_push_loading(false)
    }
  }

  async function handle_generate_invite() {
    set_invite_loading(true)
    set_invite_url('')
    set_invite_copied(false)
    try {
      const code = await generate_invite()
      set_invite_url(`${window.location.origin}/signup?invite=${code}`)
      list_invites().then(set_invites).catch(() => undefined)
    } finally {
      set_invite_loading(false)
    }
  }

  async function handle_share_invite() {
    const nav = navigator as unknown as { share?: (d: { title?: string; url?: string }) => Promise<void> }
    if (nav.share) {
      try { await nav.share({ title: 'SuperCalendar Invite', url: invite_url }) } catch { /* cancelled */ }
    } else {
      await navigator.clipboard.writeText(invite_url)
      set_invite_copied(true)
      setTimeout(() => set_invite_copied(false), 2000)
    }
  }

  async function handle_withdraw(code: string) {
    try {
      await withdraw_invite(code)
      set_invites(prev => prev ? prev.filter(i => i.code !== code) : prev)
    } catch { /* ignore */ }
  }

  async function handle_remove_member(member_uid: string) {
    set_removing_uid(member_uid)
    try {
      await remove_member(member_uid)
      set_members(prev => prev ? prev.filter(m => m.uid !== member_uid) : prev)
      set_invites(prev => prev ? prev.filter(i => i.usedBy !== member_uid) : prev)
    } catch { /* ignore */ } finally {
      set_removing_uid(null)
    }
  }

  async function handle_sign_out() {
    set_signing_out(true)
    set_sign_out_error('')
    try {
      await sign_out()
    } catch (err) {
      set_sign_out_error(err instanceof Error ? err.message : 'Sign out failed.')
      set_signing_out(false)
    }
  }

  async function handle_import(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    set_import_loading(true)
    set_import_msg('')
    try {
      const result = await importData(file, data_key ?? undefined)
      set_import_msg(result.success ? 'Backup imported successfully.' : (result.error ?? 'Import failed.'))
    } finally {
      set_import_loading(false)
      if (file_input_ref.current) file_input_ref.current.value = ''
    }
  }

  function handle_ics_change() {
    const file = ics_input_ref.current?.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const events = parse_ics(reader.result as string)
      set_ics_events(events)
      set_ics_selected(new Set(events.map(ev => ev.uid)))
      set_show_ics_modal(true)
    }
    reader.readAsText(file)
    if (ics_input_ref.current) ics_input_ref.current.value = ''
  }

  async function handle_ics_confirm() {
    set_ics_loading(true)
    try {
      for (const ev of ics_events) {
        if (!ics_selected.has(ev.uid)) continue
        const record = newRecord<CalendarEvent>({
          title: ev.title,
          date: ev.date,
          type: ev.type,
          category: null,
          repeat: 'yearly',
          startYear: ev.start_year,
          reminderOffsets: [],
          giftNotes: '',
          notes: ev.notes,
          rruleString: null,
        })
        await save_event_local(record)
      }
      set_show_ics_modal(false)
      set_ics_events([])
      set_ics_selected(new Set())
    } finally {
      set_ics_loading(false)
    }
  }

  function toggle_ics_item(uid: string) {
    set_ics_selected(prev => {
      const next = new Set(prev)
      if (next.has(uid)) next.delete(uid); else next.add(uid)
      return next
    })
  }

  async function handle_demo() {
    set_demo_loading(true)
    set_demo_msg('')
    try {
      await loadDemoData()
      set_has_demo(true)
      await load_finance()
      set_demo_msg('Demo data loaded! Browse the app to see it.')
    } catch (e) {
      set_demo_msg('Error loading demo data.')
      console.error(e)
    } finally {
      set_demo_loading(false)
    }
  }

  async function handle_clear_demo() {
    set_demo_loading(true)
    set_demo_msg('')
    try {
      await clearDemoData()
      set_has_demo(false)
      await load_finance()
      set_demo_msg('Demo data removed.')
    } catch (e) {
      set_demo_msg('Error clearing demo data.')
      console.error(e)
    } finally {
      set_demo_loading(false)
    }
  }

  const now = new Date()

  const inviter_of: Record<string, string> = {}
  if (invites) {
    for (const inv of invites) {
      if (inv.used && inv.usedBy && inv.createdBy) {
        inviter_of[inv.usedBy] = inv.createdBy
      }
    }
  }

  function can_remove(member_uid: string): boolean {
    if (member_uid === uid) return false
    if (member_uid === admin_uid) return false
    if (is_admin) return true
    return inviter_of[member_uid] === uid
  }

  // Finance forms — render as full-screen overlays before the page content
  if (show_wizard) {
    return <SetupWizard onDone={() => { set_show_wizard(false); load_finance() }} />
  }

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
    if (fin_form.kind === 'yearly_expense') {
      const target = fin_form.initial
      return (
        <YearlyExpenseForm
          initial={target}
          onSave={() => { set_fin_form(null); load_finance() }}
          onClose={() => set_fin_form(null)}
          onDelete={target ? async () => {
            await delete_yearly_expense(target.id)
            set_fin_form(null)
            load_finance()
          } : undefined}
        />
      )
    }
  }

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Profile</h1>
        <SyncIndicator />
      </div>

      <Section title="Account">
        {editing_name ? (
          <div className="py-2 border-b border-gray-100 dark:border-gray-700">
            {!shown_name && (
              <p className="text-xs text-amber-600 mb-1.5">Set your name so others can identify you.</p>
            )}
            <input
              type="text"
              value={name_input}
              onChange={e => set_name_input(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handle_save_name()}
              placeholder="Your name"
              className="w-full text-sm border border-gray-300 dark:border-gray-500 rounded-lg px-3 py-1.5 mb-1 focus:outline-none focus:ring-2 focus:ring-indigo-500 dark:bg-gray-800 dark:text-gray-100"
              autoFocus
            />
            {name_error && <p className="text-xs text-red-500 mb-1">{name_error}</p>}
            <div className="flex gap-3 mt-1">
              <button
                onClick={handle_save_name}
                disabled={name_saving}
                className="text-sm text-indigo-600 font-medium disabled:opacity-50"
              >
                {name_saving ? 'Saving…' : 'Save'}
              </button>
              {shown_name && (
                <button onClick={() => set_editing_name(false)} className="text-sm text-gray-400 dark:text-gray-500">
                  Cancel
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2 py-2 border-b border-gray-100 dark:border-gray-700">
            <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{shown_name}</p>
            {!members_loading && is_admin && (
              <span className="text-xs bg-indigo-100 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 font-medium px-1.5 py-0.5 rounded">
                Admin
              </span>
            )}
            <button
              onClick={() => { set_name_input(shown_name ?? ''); set_editing_name(true) }}
              className="ml-auto text-xs text-gray-400 dark:text-gray-500 hover:text-gray-600 dark:hover:text-gray-300"
            >
              Edit
            </button>
          </div>
        )}
        <button
          onClick={handle_sign_out}
          disabled={signing_out}
          className="w-full text-left text-sm text-red-600 py-2 disabled:opacity-50"
        >
          {signing_out ? 'Signing out…' : 'Sign out'}
        </button>
        {sign_out_error && <p className="text-xs text-red-500 mt-1">{sign_out_error}</p>}
      </Section>

      <Section title="Members">
        {members_loading ? (
          <div className="py-3 flex justify-center">
            <div className="w-5 h-5 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <>
            {members && members.length > 0 && (
              <div className="mb-3 space-y-1">
                {members.map(m => (
                  <div key={m.uid} className="flex items-center justify-between py-1.5 border-b border-gray-50 dark:border-gray-700 last:border-0">
                    <span className="text-sm text-gray-800 dark:text-gray-100 flex items-center gap-1.5">
                      {m.name}
                      {m.uid === admin_uid && (
                        <span className="text-xs bg-indigo-100 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 font-medium px-1.5 py-0.5 rounded">Admin</span>
                      )}
                      {m.uid === uid && (
                        <span className="text-xs text-gray-400 dark:text-gray-500">(you)</span>
                      )}
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="text-xs text-gray-400 dark:text-gray-500">
                        {new Date(m.joinedAt).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}
                      </span>
                      {can_remove(m.uid) && (
                        removing_uid === m.uid ? (
                          <span className="flex items-center gap-2">
                            <span className="text-xs text-gray-500 dark:text-gray-400">Remove?</span>
                            <button
                              onClick={() => handle_remove_member(m.uid)}
                              className="text-xs text-red-600 font-medium"
                            >
                              Yes
                            </button>
                            <button
                              onClick={() => set_removing_uid(null)}
                              className="text-xs text-gray-400 dark:text-gray-500"
                            >
                              No
                            </button>
                          </span>
                        ) : (
                          <button
                            onClick={() => set_removing_uid(m.uid)}
                            className="text-xs text-red-400 hover:text-red-600"
                          >
                            Remove
                          </button>
                        )
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {invites && invites.filter(i => is_admin || i.createdBy === uid).length > 0 && (
              <div className="mb-3">
                <p className="text-xs font-medium text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-1.5">Invites</p>
                <div className="space-y-1">
                  {invites.filter(i => is_admin || i.createdBy === uid).map(inv => {
                    const expired = !inv.used && !!inv.expiresAt && new Date(inv.expiresAt) < now
                    return (
                      <div key={inv.code} className="flex items-center justify-between py-1">
                        <span className="text-xs font-mono text-gray-500 dark:text-gray-400">{inv.code}</span>
                        <span className="flex items-center gap-2">
                          <span className={`text-xs ${inv.used ? 'text-green-600' : expired ? 'text-gray-400 dark:text-gray-500' : 'text-amber-500'}`}>
                            {inv.used
                              ? `Accepted${inv.usedByName ? ` by ${inv.usedByName}` : ''}`
                              : expired ? 'Expired' : 'Pending'}
                          </span>
                          {!inv.used && (
                            <button
                              onClick={() => handle_withdraw(inv.code)}
                              className="text-xs text-red-400 hover:text-red-600"
                            >
                              Withdraw
                            </button>
                          )}
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            <button
              onClick={handle_generate_invite}
              disabled={invite_loading}
              className="w-full text-left text-sm text-indigo-600 py-2 disabled:opacity-50"
            >
              {invite_loading ? 'Generating…' : 'Generate invite link'}
            </button>
            {invite_url && (
              <div className="mt-2 bg-gray-50 dark:bg-gray-800 rounded-lg p-3 space-y-2">
                <p className="text-xs text-gray-500 dark:text-gray-400">Share this link — valid for 30 days:</p>
                <p className="text-xs text-gray-700 dark:text-gray-200 break-all font-mono">{invite_url}</p>
                <button onClick={handle_share_invite} className="text-sm font-medium text-indigo-600">
                  {invite_copied ? 'Copied!' : ((navigator as unknown as { share?: unknown }).share ? 'Share' : 'Copy link')}
                </button>
              </div>
            )}
          </>
        )}
      </Section>

      <Section title="Finance profile">
        {/* Setup wizard shortcut */}
        <div className="flex items-center justify-between py-2 border-b border-gray-100 dark:border-gray-700">
          <p className="text-sm text-gray-600 dark:text-gray-300">First time? Walk through the setup wizard.</p>
          <button
            onClick={() => set_show_wizard(true)}
            className="text-sm font-medium text-indigo-600 ml-3"
          >
            Set up wizard
          </button>
        </div>

        {fin_error && (
          <div className="mb-2 p-3 bg-red-50 dark:bg-red-900/30 rounded-xl flex items-center justify-between gap-3">
            <p className="text-xs text-red-600 dark:text-red-400">{fin_error}</p>
            <button onClick={() => void load_finance()} className="text-xs text-red-600 dark:text-red-400 font-medium underline shrink-0">Retry</button>
          </div>
        )}

        {fin_loading ? (
          <div className="py-3 flex justify-center">
            <div className="w-5 h-5 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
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

            {/* Yearly Expenses */}
            <FinSubSection
              title="Yearly Expenses"
              onAdd={() => set_fin_form({ kind: 'yearly_expense', initial: null })}
              add_label="Add yearly expense"
            >
              {fin_yearly_expenses.length === 0 ? (
                <p className="text-xs text-gray-400 dark:text-gray-500 py-1">No yearly expenses added.</p>
              ) : fin_yearly_expenses.map(ye => {
                const [mm, dd] = ye.dueDate.split('-')
                const month_name = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][parseInt(mm) - 1]
                return (
                  <div key={ye.id} className="flex items-center justify-between py-2 border-b border-gray-50 dark:border-gray-700 last:border-0">
                    <div>
                      <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{ye.name}</p>
                      <p className="text-xs text-gray-400 dark:text-gray-500">Every year on {month_name} {parseInt(dd)}</p>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <p className="text-sm font-semibold text-gray-700 dark:text-gray-200">{fmt_currency(parseFloat(ye.amount), settings.currencySymbol)}</p>
                        {ye.setAsideMonthly && (
                          <p className="text-xs text-gray-400 dark:text-gray-500">{fmt_currency(parseFloat(ye.setAsideMonthly), settings.currencySymbol)}/mo</p>
                        )}
                      </div>
                      <button
                        onClick={() => set_fin_form({ kind: 'yearly_expense', initial: ye })}
                        className="text-xs text-indigo-600"
                      >
                        Edit
                      </button>
                    </div>
                  </div>
                )
              })}
            </FinSubSection>
          </>
        )}
      </Section>

      <Section title="Data">
        <button
          onClick={() => downloadBackup(data_key ?? undefined)}
          className="w-full text-left text-sm text-gray-700 dark:text-gray-200 py-2 border-b border-gray-100 dark:border-gray-700"
        >
          Export backup (encrypted JSON)
        </button>
        <button
          onClick={() => file_input_ref.current?.click()}
          disabled={import_loading}
          className="w-full text-left text-sm text-gray-700 dark:text-gray-200 py-2 border-b border-gray-100 dark:border-gray-700 disabled:opacity-50"
        >
          {import_loading ? 'Importing…' : 'Import backup'}
        </button>
        <input ref={file_input_ref} type="file" accept=".json" className="hidden" onChange={handle_import} />
        {import_msg && <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{import_msg}</p>}
        <button
          onClick={() => ics_input_ref.current?.click()}
          className="w-full text-left text-sm text-gray-700 dark:text-gray-200 py-2 border-b border-gray-100 dark:border-gray-700"
        >
          Import calendar (.ics)
        </button>
        <input ref={ics_input_ref} type="file" accept=".ics" className="hidden" onChange={handle_ics_change} />
        <Link to="/profile/settings" className="block text-sm text-gray-700 dark:text-gray-200 py-2 border-b border-gray-100 dark:border-gray-700">
          Settings
        </Link>
        <Link to="/profile/recycle-bin" className="block text-sm text-gray-700 dark:text-gray-200 py-2">
          Recycle bin
        </Link>
      </Section>

      <Section title="Sync">
        {/* Connection status */}
        <div className="flex items-center justify-between py-2 border-b border-gray-100 dark:border-gray-700">
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full flex-shrink-0 ${
              !sync_stats.is_online ? 'bg-gray-300 dark:bg-gray-600' :
              sync_stats.has_error  ? 'bg-red-500' :
              sync_stats.is_syncing ? 'bg-indigo-400 animate-pulse' :
              'bg-green-500'
            }`} />
            <span className="text-sm text-gray-700 dark:text-gray-200">
              {!sync_stats.is_online ? 'Offline' :
               sync_stats.has_error  ? 'Sync error' :
               sync_stats.is_syncing ? 'Syncing…' :
               'Connected'}
            </span>
          </div>
          {sync_stats.last_synced_at && (
            <span className="text-xs text-gray-400 dark:text-gray-500">
              Last synced {time_ago(sync_stats.last_synced_at)}
            </span>
          )}
        </div>

        {/* Outbox queue */}
        <div className="flex items-center justify-between py-2 border-b border-gray-100 dark:border-gray-700">
          <span className="text-sm text-gray-600 dark:text-gray-300">Pending push</span>
          <span className={`text-sm font-medium ${
            sync_stats.outbox_count > 0 ? 'text-amber-600' : 'text-gray-400 dark:text-gray-500'
          }`}>
            {sync_stats.outbox_count > 0
              ? `${sync_stats.outbox_count} item${sync_stats.outbox_count === 1 ? '' : 's'}`
              : 'None'}
          </span>
        </div>

        {/* Push all local data */}
        <button
          onClick={handle_push_all}
          disabled={push_loading || !sync_stats.is_online}
          className="w-full text-left text-sm text-indigo-600 py-2 disabled:opacity-50"
        >
          {push_loading ? 'Queueing…' : 'Push all local data to cloud'}
        </button>
        {push_msg && <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{push_msg}</p>}
      </Section>

      <Section title="Demo">
        {has_demo ? (
          <button
            onClick={handle_clear_demo}
            disabled={demo_loading}
            className="w-full text-sm font-medium text-red-500 py-2 disabled:opacity-50"
          >
            {demo_loading ? 'Clearing…' : 'Clear demo data'}
          </button>
        ) : (
          <button
            onClick={handle_demo}
            disabled={demo_loading}
            className="w-full text-sm font-medium text-indigo-600 py-2 disabled:opacity-50"
          >
            {demo_loading ? 'Loading…' : 'Load demo data'}
          </button>
        )}
        {demo_msg && <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{demo_msg}</p>}
      </Section>

      {/* ICS import modal */}
      {show_ics_modal && (
        <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/40">
          <div className="bg-white dark:bg-gray-900 rounded-t-2xl max-h-[80vh] flex flex-col">
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-700">
              <div>
                <h2 className="text-sm font-semibold text-gray-900 dark:text-white">Import from .ics</h2>
                <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">
                  {ics_events.length === 0
                    ? 'No events found'
                    : `${ics_events.length} event${ics_events.length === 1 ? '' : 's'} found`}
                </p>
              </div>
              <button
                onClick={() => { set_show_ics_modal(false); set_ics_events([]) }}
                className="p-1.5 rounded-full hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-400 dark:text-gray-500"
                aria-label="Close"
              >
                <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path d="M6 18L18 6M6 6l12 12" strokeWidth="2" strokeLinecap="round"/>
                </svg>
              </button>
            </div>

            {ics_events.length > 0 && (
              <div className="flex items-center justify-between px-4 py-2 bg-gray-50 dark:bg-gray-800 border-b border-gray-100 dark:border-gray-700">
                <span className="text-xs text-gray-500 dark:text-gray-400">
                  {ics_selected.size} of {ics_events.length} selected
                </span>
                <button
                  className="text-xs text-indigo-600 font-medium"
                  onClick={() => {
                    if (ics_selected.size === ics_events.length) {
                      set_ics_selected(new Set())
                    } else {
                      set_ics_selected(new Set(ics_events.map(e => e.uid)))
                    }
                  }}
                >
                  {ics_selected.size === ics_events.length ? 'Deselect all' : 'Select all'}
                </button>
              </div>
            )}

            <div className="overflow-y-auto flex-1">
              {ics_events.length === 0 ? (
                <p className="text-sm text-gray-400 dark:text-gray-500 text-center py-10 px-4">
                  No yearly birthdays or anniversaries found in this file.
                </p>
              ) : (
                <ul className="divide-y divide-gray-50 dark:divide-gray-700">
                  {ics_events.map(ev => {
                    const checked = ics_selected.has(ev.uid)
                    const type_label = ev.type === 'birthday' ? 'Birthday' : ev.type === 'anniversary' ? 'Anniversary' : 'Event'
                    const type_color = ev.type === 'birthday'
                      ? 'bg-orange-50 dark:bg-orange-900/20 text-orange-600'
                      : ev.type === 'anniversary'
                      ? 'bg-pink-50 dark:bg-pink-900/20 text-pink-600'
                      : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400'
                    const [, mm_str, dd_str] = ev.date.split('-')
                    const date_label = format(new Date(`2000-${mm_str}-${dd_str}T00:00:00`), 'MMM d')
                    const year_label = ev.start_year ? ` · ${ev.start_year}` : ''
                    return (
                      <li key={ev.uid}>
                        <button
                          className="w-full flex items-center gap-3 px-4 py-3 text-left active:bg-gray-50 dark:active:bg-gray-700"
                          onClick={() => toggle_ics_item(ev.uid)}
                        >
                          <span className={`w-5 h-5 rounded border-2 flex items-center justify-center flex-shrink-0
                            ${checked ? 'bg-indigo-600 border-indigo-600' : 'border-gray-300 dark:border-gray-600'}`}
                          >
                            {checked && (
                              <svg className="w-3 h-3 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path d="M5 13l4 4L19 7" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
                              </svg>
                            )}
                          </span>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-gray-900 dark:text-white truncate">{ev.title}</p>
                            <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">{date_label}{year_label}</p>
                          </div>
                          <span className={`text-xs font-medium px-2 py-0.5 rounded-full flex-shrink-0 ${type_color}`}>
                            {type_label}
                          </span>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>

            <div className="flex gap-2 px-4 py-3 border-t border-gray-100 dark:border-gray-700 pb-safe">
              <button
                onClick={() => { set_show_ics_modal(false); set_ics_events([]) }}
                className="flex-1 py-2.5 rounded-xl border border-gray-200 dark:border-gray-600 text-sm font-medium text-gray-600 dark:text-gray-300"
              >
                Cancel
              </button>
              <button
                onClick={() => { void handle_ics_confirm() }}
                disabled={ics_selected.size === 0 || ics_loading}
                className="flex-1 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-medium disabled:opacity-50"
              >
                {ics_loading ? 'Importing…' : `Import ${ics_selected.size > 0 ? ics_selected.size : ''}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white dark:bg-gray-900 rounded-xl shadow-sm border border-gray-100 dark:border-gray-700 overflow-hidden">
      <h2 className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide px-4 pt-3 pb-1">
        {title}
      </h2>
      <div className="px-4 pb-3">{children}</div>
    </div>
  )
}

function FinSubSection({
  title,
  onAdd,
  add_label,
  children,
}: {
  title: string
  onAdd: () => void
  add_label: string
  children: React.ReactNode
}) {
  return (
    <div className="mt-3">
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
