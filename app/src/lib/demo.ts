import { db, newRecord } from './db'
import { saveSettings } from './settings'
import type {
  Account, CreditCard, Loan, FD, RD, Investment, Insurance,
  Category, CalendarEvent, Transaction, RecurringTransaction, Budget,
  Bill, Subscription,
} from './types'

// All demo records get a 'demo_' prefix so clearDemoData() can find them without
// touching any real user data.
function dr<T extends { id: string; createdAt: string; updatedAt: string; deletedAt: string | null; schemaVersion: number }>(
  fields: Omit<T, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'schemaVersion'>,
): T {
  return { ...newRecord<T>(fields), id: 'demo_' + crypto.randomUUID().replace(/-/g, '') } as T
}

// Relative to today so demo data always looks current
function daysFromNow(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d.toISOString().slice(0, 10)
}

function monthsFromNow(n: number): string {
  const d = new Date()
  d.setMonth(d.getMonth() + n)
  return d.toISOString().slice(0, 10)
}

function pastDate(daysAgo: number): string {
  return daysFromNow(-daysAgo)
}

export async function hasDemoData(): Promise<boolean> {
  const found = await db.accounts.filter(r => r.id.startsWith('demo_')).first()
  return found !== undefined
}

export async function clearDemoData(): Promise<void> {
  const is_demo = (r: { id: string }) => r.id.startsWith('demo_')
  await Promise.all([
    db.accounts.filter(is_demo).delete(),
    db.loans.filter(is_demo).delete(),
    db.fds.filter(is_demo).delete(),
    db.rds.filter(is_demo).delete(),
    db.investments.filter(is_demo).delete(),
    db.insurances.filter(is_demo).delete(),
    db.cardEmis.filter(is_demo).delete(),
    db.transactions.filter(is_demo).delete(),
    db.recurringTransactions.filter(is_demo).delete(),
    db.incomeSources.filter(is_demo).delete(),
    db.bills.filter(is_demo).delete(),
    db.subscriptions.filter(is_demo).delete(),
    db.budgets.filter(is_demo).delete(),
    db.events.filter(is_demo).delete(),
    db.categories.filter(is_demo).delete(),
    db.goals.filter(is_demo).delete(),
    db.yearlyExpenses.filter(is_demo).delete(),
  ])
}

export async function loadDemoData(): Promise<void> {
  // ── Settings ───────────────────────────────────────────────────────────────
  await saveSettings({
    currency: 'INR',
    currencySymbol: '₹',
    country: 'IN',
    weekStart: 1,
    setupWizardDone: true,
  })

  // ── Categories ─────────────────────────────────────────────────────────────
  const cats: Category[] = [
    dr({ name: 'Salary', color: '#22c55e', kind: 'finance' }),
    dr({ name: 'Rent', color: '#ef4444', kind: 'finance' }),
    dr({ name: 'Groceries', color: '#f97316', kind: 'finance' }),
    dr({ name: 'Transport', color: '#3b82f6', kind: 'finance' }),
    dr({ name: 'Utilities', color: '#8b5cf6', kind: 'finance' }),
    dr({ name: 'Health', color: '#ec4899', kind: 'finance' }),
    dr({ name: 'Entertainment', color: '#14b8a6', kind: 'finance' }),
    dr({ name: 'Education', color: '#f59e0b', kind: 'finance' }),
    dr({ name: 'Shopping', color: '#6366f1', kind: 'finance' }),
    dr({ name: 'Birthday', color: '#f43f5e', kind: 'event' }),
    dr({ name: 'Anniversary', color: '#a855f7', kind: 'event' }),
    dr({ name: 'Festival', color: '#f59e0b', kind: 'event' }),
  ]
  await db.categories.bulkPut(cats)

  const catMap = Object.fromEntries(cats.map(c => [c.name, c.id]))

  // ── Accounts ───────────────────────────────────────────────────────────────
  const hdfc_savings = dr<Account>({
    name: 'HDFC Savings', type: 'bank',
    openingBalance: '50000', openingDate: pastDate(365),
  })
  const icici_savings = dr<Account>({
    name: 'ICICI Savings', type: 'bank',
    openingBalance: '25000', openingDate: pastDate(365),
  })
  const cash = dr<Account>({
    name: 'Cash', type: 'cash',
    openingBalance: '5000', openingDate: pastDate(365),
  })
  const hdfc_card = dr<CreditCard>({
    name: 'HDFC Regalia', type: 'credit_card',
    openingBalance: '0', openingDate: pastDate(365),
    creditLimit: '200000',
    statementDay: 15,
    dueDay: 10,
    minimumDueRule: 'minimum',
    minimumDuePercent: '5',
    interestRateMonthly: '3.5',
    lateFeeAmount: '500',
    payingAccountId: hdfc_savings.id,
    autoPay: false,
    rewardPoints: 2340,
  })

  await db.accounts.bulkPut([hdfc_savings, icici_savings, cash, hdfc_card])

  // ── Loans ──────────────────────────────────────────────────────────────────
  const home_loan = dr<Loan>({
    name: 'HDFC Home Loan', lender: 'HDFC Bank',
    principal: '5000000', interestRate: '8.5', rateType: 'floating',
    tenureMonths: 240, emiAmount: '43391',
    emiDay: 5, startDate: pastDate(730),
    payingAccountId: hdfc_savings.id,
    prepayments: [], rateChanges: [], emiHolidays: [],
  })
  const car_loan = dr<Loan>({
    name: 'SBI Car Loan', lender: 'State Bank of India',
    principal: '800000', interestRate: '9.0', rateType: 'fixed',
    tenureMonths: 60, emiAmount: '16607',
    emiDay: 10, startDate: pastDate(365),
    payingAccountId: hdfc_savings.id,
    prepayments: [], rateChanges: [], emiHolidays: [],
  })
  await db.loans.bulkPut([home_loan, car_loan])

  // ── FDs ────────────────────────────────────────────────────────────────────
  const sbi_fd = dr<FD>({
    name: 'SBI Fixed Deposit', bank: 'State Bank of India',
    principal: '100000', interestRate: '7.0',
    compounding: 'quarterly', payoutOption: 'at_maturity',
    startDate: pastDate(90), tenureMonths: 12, tenureDays: null, maturityDate: null,
    tdsRate: '10', sourceAccountId: icici_savings.id,
    payoutAccountId: icici_savings.id,
    autoRenew: false, prematureWithdrawalPenalty: '1.0',
  })
  await db.fds.put(sbi_fd)

  // ── RDs ────────────────────────────────────────────────────────────────────
  const hdfc_rd = dr<RD>({
    name: 'HDFC Recurring Deposit', bank: 'HDFC Bank',
    monthlyInstallment: '5000', interestRate: '6.5',
    startDate: pastDate(60), tenureMonths: 24,
    debitDay: 5, debitAccountId: hdfc_savings.id,
    debitShiftRule: 'next_working',
    installments: [], penaltyRate: '2.0',
  })
  await db.rds.put(hdfc_rd)

  // ── Investments ────────────────────────────────────────────────────────────
  const investments: Investment[] = [
    dr({
      name: 'HDFC Top 100 Fund — SIP', type: 'sip' as const,
      monthlyAmount: '5000', sipDay: 10,
      invested: '60000', currentValue: '68500',
      accountId: hdfc_savings.id,
    }),
    dr({
      name: 'Nifty 50 Index Fund', type: 'mutual_fund' as const,
      monthlyAmount: null, sipDay: null,
      invested: '50000', currentValue: '61200',
      accountId: hdfc_savings.id,
    }),
  ]
  await db.investments.bulkPut(investments)

  // ── Insurance ──────────────────────────────────────────────────────────────
  const insurances: Insurance[] = [
    dr({
      name: 'LIC Term Plan', insType: 'life',
      provider: 'LIC India', premium: '12000',
      frequency: 'annual' as const, nextDueDate: monthsFromNow(3),
      coverage: '10000000', policyDocument: null,
    }),
    dr({
      name: 'Star Health Family Floater', insType: 'health',
      provider: 'Star Health', premium: '18000',
      frequency: 'annual' as const, nextDueDate: monthsFromNow(6),
      coverage: '500000', policyDocument: null,
    }),
  ]
  await db.insurances.bulkPut(insurances)

  // ── Calendar events ────────────────────────────────────────────────────────
  const events: CalendarEvent[] = [
    dr({
      title: "Mom's Birthday", date: daysFromNow(14),
      type: 'birthday' as const, category: catMap['Birthday'] ?? null,
      repeat: 'yearly' as const, startYear: 1960,
      reminderOffsets: [1440, 480],
      giftNotes: 'She likes sarees and sweets.',
      notes: '', rruleString: null,
    }),
    dr({
      title: 'Wedding Anniversary', date: daysFromNow(45),
      type: 'anniversary' as const, category: catMap['Anniversary'] ?? null,
      repeat: 'yearly' as const, startYear: 2015,
      reminderOffsets: [1440, 480],
      giftNotes: '', notes: '', rruleString: null,
    }),
    dr({
      title: 'Diwali', date: daysFromNow(30),
      type: 'special' as const, category: catMap['Festival'] ?? null,
      repeat: 'yearly' as const, startYear: null,
      reminderOffsets: [1440],
      giftNotes: '', notes: 'Family gathering', rruleString: null,
    }),
  ]
  await db.events.bulkPut(events)

  // ── Income source ──────────────────────────────────────────────────────────
  await db.incomeSources.put(
    dr({
      name: 'Monthly Salary', type: 'fixed' as const,
      expectedAmount: '80000',
      rruleString: 'FREQ=MONTHLY;BYMONTHDAY=1',
    }),
  )

  // ── Recurring transactions ─────────────────────────────────────────────────
  const recurring: RecurringTransaction[] = [
    dr({
      rruleString: 'FREQ=MONTHLY;BYMONTHDAY=1',
      amount: '80000', type: 'income' as const,
      category: catMap['Salary'] ?? null,
      accountId: hdfc_savings.id, isVariable: false,
    }),
    dr({
      rruleString: 'FREQ=MONTHLY;BYMONTHDAY=1',
      amount: '20000', type: 'expense' as const,
      category: catMap['Rent'] ?? null,
      accountId: hdfc_savings.id, isVariable: false,
    }),
  ]
  await db.recurringTransactions.bulkPut(recurring)

  // ── Past transactions (last 3 months) ─────────────────────────────────────
  const txns: Transaction[] = []
  for (let month = 3; month >= 1; month--) {
    const d = new Date()
    d.setDate(1)
    d.setMonth(d.getMonth() - month)
    const ym = d.toISOString().slice(0, 7)

    txns.push(
      dr({ date: `${ym}-01`, amount: '80000', type: 'income' as const, category: catMap['Salary'] ?? null, tags: [], paymentMethod: 'bank_transfer', accountId: hdfc_savings.id, toAccountId: null, note: 'Monthly salary', attachment: null, recurringId: null, emiId: null, originalTransactionId: null, reimbursable: false, taxTag: null }),
      dr({ date: `${ym}-01`, amount: '20000', type: 'expense' as const, category: catMap['Rent'] ?? null, tags: [], paymentMethod: 'bank_transfer', accountId: hdfc_savings.id, toAccountId: null, note: 'House rent', attachment: null, recurringId: null, emiId: null, originalTransactionId: null, reimbursable: false, taxTag: null }),
      dr({ date: `${ym}-05`, amount: '43391', type: 'expense' as const, category: catMap['Rent'] ?? null, tags: ['emi'], paymentMethod: 'bank_transfer', accountId: hdfc_savings.id, toAccountId: null, note: 'Home loan EMI', attachment: null, recurringId: null, emiId: home_loan.id, originalTransactionId: null, reimbursable: false, taxTag: '80C' }),
      dr({ date: `${ym}-10`, amount: '16607', type: 'expense' as const, category: null, tags: ['emi'], paymentMethod: 'bank_transfer', accountId: hdfc_savings.id, toAccountId: null, note: 'Car loan EMI', attachment: null, recurringId: null, emiId: car_loan.id, originalTransactionId: null, reimbursable: false, taxTag: null }),
      dr({ date: `${ym}-12`, amount: '4500', type: 'expense' as const, category: catMap['Groceries'] ?? null, tags: [], paymentMethod: 'upi', accountId: hdfc_savings.id, toAccountId: null, note: 'Monthly groceries', attachment: null, recurringId: null, emiId: null, originalTransactionId: null, reimbursable: false, taxTag: null }),
      dr({ date: `${ym}-18`, amount: '1800', type: 'expense' as const, category: catMap['Utilities'] ?? null, tags: [], paymentMethod: 'upi', accountId: hdfc_savings.id, toAccountId: null, note: 'Electricity bill', attachment: null, recurringId: null, emiId: null, originalTransactionId: null, reimbursable: false, taxTag: null }),
      dr({ date: `${ym}-20`, amount: '2200', type: 'expense' as const, category: catMap['Transport'] ?? null, tags: [], paymentMethod: 'upi', accountId: hdfc_savings.id, toAccountId: null, note: 'Fuel + metro', attachment: null, recurringId: null, emiId: null, originalTransactionId: null, reimbursable: false, taxTag: null }),
    )
  }
  await db.transactions.bulkPut(txns)

  // ── Bills ──────────────────────────────────────────────────────────────────
  const bills: Bill[] = [
    dr({ name: 'Electricity', amount: '1800', isEstimated: true, dueDay: 18, rruleString: null, accountId: hdfc_savings.id, autoDebit: false, monthlyStatus: [] }),
    dr({ name: 'Mobile Recharge', amount: '299', isEstimated: false, dueDay: 1, rruleString: null, accountId: hdfc_savings.id, autoDebit: true, monthlyStatus: [] }),
    dr({ name: 'Internet', amount: '999', isEstimated: false, dueDay: 10, rruleString: null, accountId: hdfc_savings.id, autoDebit: false, monthlyStatus: [] }),
  ]
  await db.bills.bulkPut(bills)

  // ── Subscriptions ──────────────────────────────────────────────────────────
  const subs: Subscription[] = [
    dr({ name: 'Netflix', amount: '649', renewalDate: monthsFromNow(1), cycle: 'monthly' as const, accountId: hdfc_card.id }),
    dr({ name: 'Spotify', amount: '119', renewalDate: monthsFromNow(1), cycle: 'monthly' as const, accountId: hdfc_card.id }),
    dr({ name: 'Google One 100GB', amount: '130', renewalDate: monthsFromNow(1), cycle: 'monthly' as const, accountId: hdfc_card.id }),
  ]
  await db.subscriptions.bulkPut(subs)

  // ── Budgets ────────────────────────────────────────────────────────────────
  const budgets: Budget[] = [
    dr({ category: catMap['Groceries'] ?? 'Groceries', monthlyLimit: '6000' }),
    dr({ category: catMap['Transport'] ?? 'Transport', monthlyLimit: '3000' }),
    dr({ category: catMap['Entertainment'] ?? 'Entertainment', monthlyLimit: '2000' }),
    dr({ category: catMap['Shopping'] ?? 'Shopping', monthlyLimit: '5000' }),
  ]
  await db.budgets.bulkPut(budgets)
}
