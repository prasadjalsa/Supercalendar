import { useState, useEffect } from 'react'
import { saveSettings } from '../lib/settings'
import { list_accounts, delete_account, list_loans, delete_loan, list_fds, delete_fd, list_rds, delete_rd } from '../lib/money'
import { useSettings } from '../hooks/useSettings'
import { AccountForm } from './AccountForm'
import { LoanForm } from './LoanForm'
import { FDForm } from './FDForm'
import { RDForm } from './RDForm'
import type { Account, CreditCard, Loan, FD, RD } from '../lib/types'

interface SetupWizardProps {
  onDone: () => void
}

type FormOpen =
  | { kind: 'account_bank'; initial: Account | null }
  | { kind: 'account_card'; initial: CreditCard | null }
  | { kind: 'loan'; initial: Loan | null }
  | { kind: 'fd'; initial: FD | null }
  | { kind: 'rd'; initial: RD | null }
  | null

const STEPS = [
  { title: 'Welcome', subtitle: 'Set up your financial profile' },
  { title: 'Bank accounts', subtitle: 'Add your savings and current accounts' },
  { title: 'Credit cards', subtitle: 'Add your credit cards' },
  { title: 'Loans', subtitle: 'Add any active loans' },
  { title: 'Fixed Deposits', subtitle: 'Add any FDs' },
  { title: 'Recurring Deposits', subtitle: 'Add any RDs' },
  { title: 'Done', subtitle: 'Your financial profile is ready' },
]

const TOTAL_STEPS = STEPS.length  // 7 (index 0–6)

export function SetupWizard({ onDone }: SetupWizardProps) {
  const [step, set_step] = useState(0)
  const settings = useSettings()
  const [form_open, set_form_open] = useState<FormOpen>(null)
  const [accounts, set_accounts] = useState<(Account | CreditCard)[]>([])
  const [loans, set_loans] = useState<Loan[]>([])
  const [fds, set_fds] = useState<FD[]>([])
  const [rds, set_rds] = useState<RD[]>([])

  useEffect(() => {
    reload_all()
  }, [])

  async function reload_all() {
    const [acc, ln, fd_list, rd_list] = await Promise.all([
      list_accounts(), list_loans(), list_fds(), list_rds(),
    ])
    set_accounts(acc)
    set_loans(ln)
    set_fds(fd_list)
    set_rds(rd_list)
  }

  async function handle_done() {
    await saveSettings({ setupWizardDone: true })
    onDone()
  }

  async function handle_skip_all() {
    await saveSettings({ setupWizardDone: true })
    onDone()
  }

  function next_step() {
    if (step < TOTAL_STEPS - 1) set_step(s => s + 1)
    else handle_done()
  }

  function prev_step() {
    if (step > 0) set_step(s => s - 1)
  }

  // Render the open form (covers the wizard while open)
  if (form_open) {
    if (form_open.kind === 'account_bank' || form_open.kind === 'account_card') {
      return (
        <AccountForm
          initial={form_open.initial}
          onSave={async () => { await reload_all(); set_form_open(null) }}
          onClose={() => set_form_open(null)}
          onDelete={form_open.initial ? async () => {
            await delete_account(form_open.initial!.id)
            await reload_all()
            set_form_open(null)
          } : undefined}
        />
      )
    }
    if (form_open.kind === 'loan') {
      return (
        <LoanForm
          initial={form_open.initial}
          onSave={async () => { await reload_all(); set_form_open(null) }}
          onClose={() => set_form_open(null)}
          onDelete={form_open.initial ? async () => {
            await delete_loan(form_open.initial!.id)
            await reload_all()
            set_form_open(null)
          } : undefined}
        />
      )
    }
    if (form_open.kind === 'fd') {
      return (
        <FDForm
          initial={form_open.initial}
          onSave={async () => { await reload_all(); set_form_open(null) }}
          onClose={() => set_form_open(null)}
          onDelete={form_open.initial ? async () => {
            await delete_fd(form_open.initial!.id)
            await reload_all()
            set_form_open(null)
          } : undefined}
        />
      )
    }
    if (form_open.kind === 'rd') {
      return (
        <RDForm
          initial={form_open.initial}
          onSave={async () => { await reload_all(); set_form_open(null) }}
          onClose={() => set_form_open(null)}
          onDelete={form_open.initial ? async () => {
            await delete_rd(form_open.initial!.id)
            await reload_all()
            set_form_open(null)
          } : undefined}
        />
      )
    }
  }

  const bank_accounts = accounts.filter(a => a.type !== 'credit_card')
  const credit_cards  = accounts.filter(a => a.type === 'credit_card') as CreditCard[]

  return (
    <div className="fixed inset-0 z-50 bg-white dark:bg-gray-900 flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-700">
        <div className="text-sm font-medium text-gray-500 dark:text-gray-400">
          {step > 0 && step < TOTAL_STEPS - 1 ? `${step} of ${TOTAL_STEPS - 2}` : ''}
        </div>
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">{STEPS[step].title}</h2>
        <button onClick={handle_skip_all} className="text-sm text-gray-400 dark:text-gray-500">
          Skip all
        </button>
      </div>

      {/* Progress dots */}
      {step > 0 && step < TOTAL_STEPS - 1 && (
        <div className="flex justify-center gap-1.5 py-2">
          {Array.from({ length: TOTAL_STEPS - 2 }, (_, i) => (
            <span
              key={i}
              className={`w-1.5 h-1.5 rounded-full ${i + 1 === step ? 'bg-indigo-600' : i + 1 < step ? 'bg-indigo-300' : 'bg-gray-200 dark:bg-gray-700'}`}
            />
          ))}
        </div>
      )}

      {/* Step content */}
      <div className="flex-1 overflow-y-auto px-4 py-5">
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-6">{STEPS[step].subtitle}</p>

        {/* Step 0: Welcome */}
        {step === 0 && (
          <div className="space-y-4">
            <p className="text-sm text-gray-600 dark:text-gray-300">
              In a few steps, you'll add your bank accounts, credit cards, loans, FDs, and RDs.
              This takes about 5 minutes and can be skipped at any step.
            </p>
            <p className="text-sm text-gray-600 dark:text-gray-300">
              All data stays on your device and is encrypted — nothing is shared.
            </p>
          </div>
        )}

        {/* Step 1: Bank accounts */}
        {step === 1 && (
          <div className="space-y-3">
            {bank_accounts.map(a => (
              <div key={a.id} className="flex items-center justify-between bg-gray-50 dark:bg-gray-800 rounded-xl px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{a.name}</p>
                  <p className="text-xs text-gray-400 dark:text-gray-500 capitalize">{a.type}</p>
                </div>
                <button
                  onClick={() => set_form_open({ kind: 'account_bank', initial: a })}
                  className="text-xs text-indigo-600"
                >
                  Edit
                </button>
              </div>
            ))}
            <button
              onClick={() => set_form_open({ kind: 'account_bank', initial: null })}
              className="w-full py-3 border-2 border-dashed border-gray-200 dark:border-gray-600 rounded-xl text-sm text-indigo-600 font-medium"
            >
              + Add account
            </button>
          </div>
        )}

        {/* Step 2: Credit cards */}
        {step === 2 && (
          <div className="space-y-3">
            {credit_cards.map(c => (
              <div key={c.id} className="flex items-center justify-between bg-gray-50 dark:bg-gray-800 rounded-xl px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{c.name}</p>
                  <p className="text-xs text-gray-400 dark:text-gray-500">Limit {settings.currencySymbol}{parseInt(c.creditLimit).toLocaleString('en-IN')}</p>
                </div>
                <button
                  onClick={() => set_form_open({ kind: 'account_card', initial: c })}
                  className="text-xs text-indigo-600"
                >
                  Edit
                </button>
              </div>
            ))}
            <button
              onClick={() => set_form_open({ kind: 'account_card', initial: null })}
              className="w-full py-3 border-2 border-dashed border-gray-200 dark:border-gray-600 rounded-xl text-sm text-indigo-600 font-medium"
            >
              + Add credit card
            </button>
          </div>
        )}

        {/* Step 3: Loans */}
        {step === 3 && (
          <div className="space-y-3">
            {loans.map(l => (
              <div key={l.id} className="flex items-center justify-between bg-gray-50 dark:bg-gray-800 rounded-xl px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{l.name}</p>
                  <p className="text-xs text-gray-400 dark:text-gray-500">{l.lender} · {settings.currencySymbol}{parseInt(l.emiAmount).toLocaleString('en-IN')}/mo</p>
                </div>
                <button
                  onClick={() => set_form_open({ kind: 'loan', initial: l })}
                  className="text-xs text-indigo-600"
                >
                  Edit
                </button>
              </div>
            ))}
            <button
              onClick={() => set_form_open({ kind: 'loan', initial: null })}
              className="w-full py-3 border-2 border-dashed border-gray-200 dark:border-gray-600 rounded-xl text-sm text-indigo-600 font-medium"
            >
              + Add loan
            </button>
          </div>
        )}

        {/* Step 4: FDs */}
        {step === 4 && (
          <div className="space-y-3">
            {fds.map(f => (
              <div key={f.id} className="flex items-center justify-between bg-gray-50 dark:bg-gray-800 rounded-xl px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{f.name}</p>
                  <p className="text-xs text-gray-400 dark:text-gray-500">{f.bank} · {settings.currencySymbol}{parseInt(f.principal).toLocaleString('en-IN')}</p>
                </div>
                <button
                  onClick={() => set_form_open({ kind: 'fd', initial: f })}
                  className="text-xs text-indigo-600"
                >
                  Edit
                </button>
              </div>
            ))}
            <button
              onClick={() => set_form_open({ kind: 'fd', initial: null })}
              className="w-full py-3 border-2 border-dashed border-gray-200 dark:border-gray-600 rounded-xl text-sm text-indigo-600 font-medium"
            >
              + Add FD
            </button>
          </div>
        )}

        {/* Step 5: RDs */}
        {step === 5 && (
          <div className="space-y-3">
            {rds.map(r => (
              <div key={r.id} className="flex items-center justify-between bg-gray-50 dark:bg-gray-800 rounded-xl px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-gray-800 dark:text-gray-100">{r.name}</p>
                  <p className="text-xs text-gray-400 dark:text-gray-500">{r.bank} · {settings.currencySymbol}{parseInt(r.monthlyInstallment).toLocaleString('en-IN')}/mo</p>
                </div>
                <button
                  onClick={() => set_form_open({ kind: 'rd', initial: r })}
                  className="text-xs text-indigo-600"
                >
                  Edit
                </button>
              </div>
            ))}
            <button
              onClick={() => set_form_open({ kind: 'rd', initial: null })}
              className="w-full py-3 border-2 border-dashed border-gray-200 dark:border-gray-600 rounded-xl text-sm text-indigo-600 font-medium"
            >
              + Add RD
            </button>
          </div>
        )}

        {/* Step 6: Done */}
        {step === TOTAL_STEPS - 1 && (
          <div className="space-y-4">
            <p className="text-sm text-gray-600 dark:text-gray-300">
              You've added {accounts.length} account{accounts.length !== 1 ? 's' : ''},
              {' '}{loans.length} loan{loans.length !== 1 ? 's' : ''},
              {' '}{fds.length} FD{fds.length !== 1 ? 's' : ''}, and
              {' '}{rds.length} RD{rds.length !== 1 ? 's' : ''}.
            </p>
            <p className="text-sm text-gray-600 dark:text-gray-300">
              You can add or edit these anytime from the Finance section in your profile.
            </p>
          </div>
        )}
      </div>

      {/* Footer navigation */}
      <div className="px-4 py-4 border-t border-gray-100 dark:border-gray-700 flex gap-3">
        {step > 0 && step < TOTAL_STEPS - 1 && (
          <button
            onClick={prev_step}
            className="flex-1 py-3 rounded-xl text-sm font-medium bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300"
          >
            Back
          </button>
        )}
        <button
          onClick={step === TOTAL_STEPS - 1 ? handle_done : next_step}
          className="flex-1 py-3 rounded-xl text-sm font-semibold bg-indigo-600 text-white"
        >
          {step === 0 ? 'Get started' : step === TOTAL_STEPS - 1 ? 'Done' : 'Next'}
        </button>
      </div>

      {/* Skip this step (steps 1–5) */}
      {step > 0 && step < TOTAL_STEPS - 1 && (
        <div className="pb-4 text-center">
          <button onClick={next_step} className="text-sm text-gray-400 dark:text-gray-500">
            Skip this step
          </button>
        </div>
      )}
    </div>
  )
}
