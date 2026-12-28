import { describe, it, expect } from 'vitest'
import { compute_forecast, monthly_summary } from '../lib/forecast'
import type { Loan, FD, RD, Account, IncomeSource } from '../lib/types'

function base_loan(overrides: Partial<Loan> = {}): Loan {
  return {
    id: 'ln1', createdAt: '', updatedAt: '', deletedAt: null, schemaVersion: 1,
    name: 'Home Loan',
    lender: 'SBI',
    principal: '1000000',
    interestRate: '8.5',
    rateType: 'fixed',
    tenureMonths: 12,
    emiAmount: '87368',
    emiDay: 5,
    startDate: '2026-01-01',
    payingAccountId: null,
    prepayments: [],
    rateChanges: [],
    emiHolidays: [],
    ...overrides,
  }
}

function base_fd(overrides: Partial<FD> = {}): FD {
  return {
    id: 'fd1', createdAt: '', updatedAt: '', deletedAt: null, schemaVersion: 2,
    name: 'SBI FD',
    bank: 'SBI',
    principal: '100000',
    interestRate: '7.0',
    compounding: 'quarterly',
    payoutOption: 'at_maturity',
    startDate: '2026-01-01',
    tenureMonths: 12,
    tenureDays: null,
    maturityDate: null,
    tdsRate: '10',
    sourceAccountId: null,
    payoutAccountId: null,
    autoRenew: false,
    prematureWithdrawalPenalty: '1',
    ...overrides,
  }
}

function base_rd(overrides: Partial<RD> = {}): RD {
  const installments = Array.from({ length: 12 }, (_, i) => ({
    date: `2026-${String(i + 2).padStart(2, '0')}-01`,
    status: 'scheduled' as const,
    shiftedToDate: null,
    penaltyApplied: false,
  }))
  return {
    id: 'rd1', createdAt: '', updatedAt: '', deletedAt: null, schemaVersion: 1,
    name: 'Post Office RD',
    bank: 'Post Office',
    monthlyInstallment: '5000',
    interestRate: '6.5',
    startDate: '2026-01-01',
    tenureMonths: 12,
    debitDay: 1,
    debitAccountId: null,
    debitShiftRule: 'none',
    installments,
    penaltyRate: '2',
    ...overrides,
  }
}

function base_income_source(overrides: Partial<IncomeSource> = {}): IncomeSource {
  return {
    id: 'src1', createdAt: '', updatedAt: '', deletedAt: null, schemaVersion: 1,
    name: 'Salary',
    type: 'fixed',
    expectedAmount: '50000',
    rruleString: 'FREQ=MONTHLY;BYMONTHDAY=1',
    ...overrides,
  }
}

function base_account(overrides: Partial<Account> = {}): Account {
  return {
    id: 'acc1', createdAt: '', updatedAt: '', deletedAt: null, schemaVersion: 1,
    name: 'Savings',
    type: 'bank',
    openingBalance: '0',
    openingDate: '2026-01-01',
    ...overrides,
  }
}

const TODAY = '2026-01-01'

describe('compute_forecast — loan EMI', () => {
  it('generates one outflow per month for the loan tenure', () => {
    const loan = base_loan({ startDate: '2025-12-01', tenureMonths: 6, emiDay: 5, emiAmount: '10000' })
    const items = compute_forecast(12, [base_account()], [loan], [], [], [], [], [], TODAY)
    const emi_items = items.filter(it => it.source === loan.id)
    // 6 EMI dates starting 2026-01-05 through 2026-06-05
    expect(emi_items.length).toBe(6)
    expect(emi_items[0].date).toBe('2026-01-05')
    expect(emi_items[0].amount).toBe('-10000')
    expect(emi_items[5].date).toBe('2026-06-05')
  })

  it('excludes EMIs before today and after tenure ends', () => {
    const loan = base_loan({ startDate: '2025-01-01', tenureMonths: 6 })
    // All 6 EMIs fall in 2025, before TODAY=2026-01-01 — none should appear
    const items = compute_forecast(12, [base_account()], [loan], [], [], [], [], [], TODAY)
    const emi_items = items.filter(it => it.source === loan.id)
    expect(emi_items.length).toBe(0)
  })
})

describe('compute_forecast — FD cumulative maturity', () => {
  it('generates one inflow on the maturity date', () => {
    // FD matures 2027-01-01 (12 months from 2026-01-01)
    const fd = base_fd({ startDate: '2026-01-01', tenureMonths: 12 })
    const items = compute_forecast(12, [base_account()], [], [fd], [], [], [], [], TODAY)
    const fd_items = items.filter(it => it.source === fd.id)
    expect(fd_items.length).toBe(1)
    expect(fd_items[0].date).toBe('2027-01-01')
    const amount = parseFloat(fd_items[0].amount)
    expect(amount).toBeGreaterThan(100000)   // net maturity > principal
    expect(amount).toBeLessThan(110000)
  })
})

describe('compute_forecast — RD', () => {
  it('generates 12 monthly outflows and 1 maturity inflow', () => {
    const rd = base_rd()
    const items = compute_forecast(13, [base_account()], [], [], [rd], [], [], [], TODAY)
    const outflows = items.filter(it => it.source === rd.id && parseFloat(it.amount) < 0)
    const inflows  = items.filter(it => it.source === rd.id && parseFloat(it.amount) > 0)
    // 12 scheduled debit installments (2026-02-01 through 2027-01-01)
    expect(outflows.length).toBe(12)
    expect(outflows[0].amount).toBe('-5000')
    // 1 maturity inflow
    expect(inflows.length).toBe(1)
    expect(parseFloat(inflows[0].amount)).toBeGreaterThan(60000)  // 12 × 5000 + interest
  })
})

describe('compute_forecast — fixed income source', () => {
  it('generates monthly inflows on the correct day', () => {
    const src = base_income_source({ rruleString: 'FREQ=MONTHLY;BYMONTHDAY=1' })
    const items = compute_forecast(3, [base_account()], [], [], [], [], [], [src], TODAY)
    const src_items = items.filter(it => it.source === src.id)
    expect(src_items.length).toBe(3)
    expect(src_items[0].date).toBe('2026-02-01')
    expect(src_items[1].date).toBe('2026-03-01')
    expect(src_items[0].amount).toBe('50000')
    expect(src_items[0].confidence).toBe('fixed')
  })
})

describe('monthly_summary', () => {
  it('computes correct opening and closing balances', () => {
    const items = [
      { date: '2026-02-01', source: 's', accountId: '', amount: '50000', confidence: 'fixed' as const, label: 'In' },
      { date: '2026-02-05', source: 's', accountId: '', amount: '-10000', confidence: 'fixed' as const, label: 'Out' },
    ]
    const summaries = monthly_summary(items, 100000, 2, TODAY)
    expect(summaries[0].year_month).toBe('2026-02')
    expect(summaries[0].inflows).toBe(50000)
    expect(summaries[0].outflows).toBe(10000)
    expect(summaries[0].opening).toBe(100000)
    expect(summaries[0].closing).toBeCloseTo(140000)
    expect(summaries[0].has_shortfall).toBe(false)
    expect(summaries[1].opening).toBeCloseTo(140000)
  })

  it('flags shortfall when closing balance goes negative', () => {
    const items = [
      { date: '2026-02-01', source: 's', accountId: '', amount: '-200000', confidence: 'fixed' as const, label: 'Big out' },
    ]
    const summaries = monthly_summary(items, 50000, 1, TODAY)
    expect(summaries[0].has_shortfall).toBe(true)
    expect(summaries[0].closing).toBeLessThan(0)
  })
})
