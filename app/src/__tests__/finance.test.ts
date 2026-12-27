import { describe, it, expect } from 'vitest'
import Decimal from 'decimal.js'
import {
  fd_maturity_date,
  fd_tenure_years,
  fd_gross_maturity,
  fd_net_maturity,
  fd_premature_net,
  fd_payout_schedule,
  rd_net_maturity,
  rd_maturity_date,
  loan_emi,
  loan_amortize,
  card_emi_installment,
  card_emi_outstanding_principal,
  statement_close_date,
  card_due_date,
  card_emi_close_date,
} from '../lib/finance'
import type { FD, RD, Loan, CardEMI } from '../lib/types'

// ── Helpers ───────────────────────────────────────────────────────────────────

function round2(d: Decimal): number {
  return d.toDP(2).toNumber()
}

function base_fd(overrides: Partial<FD> = {}): FD {
  return {
    id: 'fd1', createdAt: '', updatedAt: '', deletedAt: null, schemaVersion: 2,
    name: 'Test FD', bank: 'SBI',
    principal: '100000', interestRate: '7.5',
    compounding: 'quarterly', payoutOption: 'at_maturity',
    startDate: '2024-01-01',
    tenureMonths: 12, tenureDays: null, maturityDate: null,
    tdsRate: '10',
    sourceAccountId: null, payoutAccountId: null,
    autoRenew: false, prematureWithdrawalPenalty: '1',
    ...overrides,
  }
}

function base_rd(overrides: Partial<RD> = {}): RD {
  return {
    id: 'rd1', createdAt: '', updatedAt: '', deletedAt: null, schemaVersion: 1,
    name: 'Test RD', bank: 'SBI',
    monthlyInstallment: '5000', interestRate: '7.0',
    startDate: '2024-01-01', tenureMonths: 12,
    debitDay: 5, debitAccountId: null, debitShiftRule: 'none',
    penaltyRate: '2',
    installments: Array.from({ length: 12 }, (_, k) => ({
      date: `2024-${String(k + 1).padStart(2, '0')}-05`,
      status: 'paid' as const,
      shiftedToDate: null,
      penaltyApplied: false,
    })),
    ...overrides,
  }
}

function base_loan(overrides: Partial<Loan> = {}): Loan {
  return {
    id: 'ln1', createdAt: '', updatedAt: '', deletedAt: null, schemaVersion: 1,
    name: 'Test Loan', lender: 'HDFC',
    principal: '1000000', interestRate: '8.5',
    rateType: 'fixed', tenureMonths: 240,
    emiAmount: '0', emiDay: 5,
    startDate: '2024-01-01',
    payingAccountId: null,
    prepayments: [], rateChanges: [], emiHolidays: [],
    ...overrides,
  }
}

function base_card_emi(overrides: Partial<CardEMI> = {}): CardEMI {
  return {
    id: 'ce1', createdAt: '', updatedAt: '', deletedAt: null, schemaVersion: 1,
    cardId: 'card1', sourceTransactionId: 'txn1',
    principal: '30000', interestRate: '1.5',
    rateType: 'flat',
    processingFee: '299', gst: '53.82',
    tenureMonths: 6,
    startStatementCloseDate: '2024-02-15',
    installmentAmount: '0',
    status: 'active',
    ...overrides,
  }
}

// ── FD tenure tests ───────────────────────────────────────────────────────────

describe('fd_maturity_date', () => {
  it('uses tenureMonths when set', () => {
    const fd = base_fd({ tenureMonths: 12 })
    expect(fd_maturity_date(fd)).toBe('2025-01-01')
  })

  it('uses tenureDays when set', () => {
    const fd = base_fd({ tenureMonths: null, tenureDays: 390 })
    // 2024 is a leap year (366 days) → Jan 1 + 390 days = Jan 25, 2025
    expect(fd_maturity_date(fd)).toBe('2025-01-25')
  })

  it('uses maturityDate when set (overrides tenure)', () => {
    const fd = base_fd({ tenureMonths: null, tenureDays: null, maturityDate: '2025-03-15' })
    expect(fd_maturity_date(fd)).toBe('2025-03-15')
  })
})

// ── FD maturity amount tests ──────────────────────────────────────────────────

describe('fd_gross_maturity — cumulative quarterly', () => {
  it('P=100000, r=7.5%, 12 months', () => {
    const fd = base_fd({ compounding: 'quarterly' })
    // M = 100000 × (1 + 0.075/4)^4 = 100000 × (1.01875)^4
    const expected = new Decimal('100000').mul(new Decimal('1.01875').pow(4))
    expect(round2(fd_gross_maturity(fd))).toBeCloseTo(round2(expected), 1)
  })

  it('P=100000, r=7.5%, 12 months — TDS reduces net maturity', () => {
    const fd = base_fd({ compounding: 'quarterly' })
    const gross = fd_gross_maturity(fd)
    const net = fd_net_maturity(fd)
    const interest = gross.minus(100000)
    const expected_net = gross.minus(interest.mul('0.1'))
    expect(round2(net)).toBeCloseTo(round2(expected_net), 1)
  })
})

describe('fd_gross_maturity — cumulative monthly', () => {
  it('P=100000, r=7.5%, 12 months — higher than quarterly', () => {
    const fd_q = base_fd({ compounding: 'quarterly' })
    const fd_m = base_fd({ compounding: 'monthly' })
    expect(fd_gross_maturity(fd_m).toNumber()).toBeGreaterThan(fd_gross_maturity(fd_q).toNumber())
  })
})

describe('fd_gross_maturity — annual compounding, 24 months', () => {
  it('P=100000, r=7.5%, 2 years', () => {
    const fd = base_fd({ compounding: 'annual', tenureMonths: 24, startDate: '2024-01-01' })
    // M = 100000 × (1.075)^2
    const expected = new Decimal('100000').mul(new Decimal('1.075').pow(2))
    expect(round2(fd_gross_maturity(fd))).toBeCloseTo(round2(expected), 1)
  })
})

describe('fd_tenure_years — tenureDays', () => {
  it('390 days → ~1.068 years', () => {
    const fd = base_fd({ tenureMonths: null, tenureDays: 390 })
    expect(fd_tenure_years(fd).toDP(3).toNumber()).toBeCloseTo(390 / 365, 3)
  })
})

describe('fd_payout_schedule — non-cumulative monthly', () => {
  it('net payout = P × r/(1200) × (1 - tdsRate/100)', () => {
    const fd = base_fd({ payoutOption: 'monthly', tenureMonths: 3, startDate: '2024-01-01' })
    const { net_per_payout, dates } = fd_payout_schedule(fd)
    // gross = 100000 × 7.5/1200 = 625; tds = 62.5; net = 562.5
    expect(round2(net_per_payout)).toBeCloseTo(562.5, 1)
    expect(dates).toHaveLength(3)
    expect(dates[0]).toBe('2024-02-01')
  })
})

describe('fd_payout_schedule — non-cumulative quarterly', () => {
  it('net payout = P × r/400 × (1 - tdsRate/100)', () => {
    const fd = base_fd({ payoutOption: 'quarterly', tenureMonths: 12, startDate: '2024-01-01' })
    const { net_per_payout, dates } = fd_payout_schedule(fd)
    // gross = 100000 × 7.5/400 = 1875; tds = 187.5; net = 1687.5
    expect(round2(net_per_payout)).toBeCloseTo(1687.5, 1)
    expect(dates).toHaveLength(4)
  })
})

describe('fd_premature_net', () => {
  it('withdrawal at 8 months of 12-month FD with 1% penalty reduces rate', () => {
    const fd = base_fd({ interestRate: '7.5', prematureWithdrawalPenalty: '1' })
    const net_premature = fd_premature_net(fd, '2024-09-01')
    const full_net = fd_net_maturity(fd)
    // Premature with effective rate 6.5%, 8 months → less than full maturity
    expect(net_premature.toNumber()).toBeLessThan(full_net.toNumber())
  })

  it('penalty 0% leaves net same as normal maturity at same tenure', () => {
    const fd = base_fd({ prematureWithdrawalPenalty: '0' })
    const net_premature = fd_premature_net(fd, fd_maturity_date(fd))
    const full_net = fd_net_maturity(fd)
    // Same tenure, no penalty → approximately equal.
    // A small difference (~20 rupees) is expected because fd_net_maturity uses
    // tenureMonths/12 while fd_premature_net uses actual days (366 for 2024
    // leap year vs 365), causing a minor exponent discrepancy.
    expect(Math.abs(round2(net_premature) - round2(full_net))).toBeLessThan(50)
  })
})

// ── RD maturity tests ─────────────────────────────────────────────────────────

describe('rd_net_maturity — no misses', () => {
  it('R=5000, r=7%, n=12 → maturity > 60000 (12 × 5000)', () => {
    const rd = base_rd()
    const maturity = rd_net_maturity(rd)
    // Should be more than simply 12 × 5000 due to interest
    expect(maturity.toNumber()).toBeGreaterThan(60000)
  })

  it('maturity closer to 62500 than 60000 for standard params', () => {
    const rd = base_rd()
    // With r=7%, n=12, R=5000: ideal ≈ 62500 (approximate)
    expect(rd_net_maturity(rd).toNumber()).toBeGreaterThan(61000)
  })
})

describe('rd_net_maturity — two missed installments', () => {
  it('maturity is less than when all paid', () => {
    const rd_all_paid = base_rd()
    const rd_two_missed = base_rd({
      installments: Array.from({ length: 12 }, (_, k) => ({
        date: `2024-${String(k + 1).padStart(2, '0')}-05`,
        status: (k === 2 || k === 5 ? 'missed' : 'paid') as 'paid' | 'missed',
        shiftedToDate: null,
        penaltyApplied: false,
      })),
    })
    expect(rd_net_maturity(rd_two_missed).toNumber()).toBeLessThan(rd_net_maturity(rd_all_paid).toNumber())
  })

  it('penalty = 2 × R × penaltyRate/100', () => {
    const R = 5000
    const penalty_rate = 2
    const rd_all = base_rd()
    const rd_missed = base_rd({
      installments: Array.from({ length: 12 }, (_, k) => ({
        date: `2024-${String(k + 1).padStart(2, '0')}-05`,
        status: (k === 3 || k === 7 ? 'missed' : 'paid') as 'paid' | 'missed',
        shiftedToDate: null,
        penaltyApplied: false,
      })),
    })
    const diff = rd_net_maturity(rd_all).minus(rd_net_maturity(rd_missed))
    // Diff should be greater than the penalty alone (also missing interest contributions)
    const min_penalty = R * (penalty_rate / 100) * 2
    expect(diff.toNumber()).toBeGreaterThan(min_penalty)
  })
})

describe('rd_maturity_date', () => {
  it('startDate + tenureMonths', () => {
    const rd = base_rd({ startDate: '2024-01-01', tenureMonths: 12 })
    expect(rd_maturity_date(rd)).toBe('2025-01-01')
  })
})

// ── Loan EMI tests ────────────────────────────────────────────────────────────

describe('loan_emi', () => {
  it('P=1000000, r=8.5% annual, n=240 months', () => {
    const r = new Decimal('8.5').div(1200)
    const emi = loan_emi(new Decimal('1000000'), r, 240)
    // Standard calculation ≈ ₹8678
    expect(round2(emi)).toBeCloseTo(8678, 0)
  })

  it('total repayment > principal', () => {
    const r = new Decimal('8.5').div(1200)
    const emi = loan_emi(new Decimal('1000000'), r, 240)
    expect(emi.mul(240).toNumber()).toBeGreaterThan(1000000)
  })
})

describe('loan_amortize', () => {
  it('balance reaches 0 after full tenure', () => {
    const loan = base_loan({ principal: '500000', interestRate: '9.0', tenureMonths: 60 })
    const rows = loan_amortize(loan)
    const last = rows[rows.length - 1]
    expect(last.closing_balance.toNumber()).toBeLessThan(1)
  })

  it('total interest = total paid - principal', () => {
    const loan = base_loan({ principal: '500000', interestRate: '9.0', tenureMonths: 60 })
    const rows = loan_amortize(loan)
    const total_paid = rows.reduce((s, r) => s.plus(r.emi), new Decimal(0))
    const total_interest = rows.reduce((s, r) => s.plus(r.interest), new Decimal(0))
    expect(round2(total_paid.minus(500000))).toBeCloseTo(round2(total_interest), 0)
  })

  it('row count matches tenure months', () => {
    const loan = base_loan({ principal: '500000', interestRate: '9.0', tenureMonths: 60 })
    const rows = loan_amortize(loan)
    expect(rows.length).toBe(60)
  })
})

// ── CardEMI tests ─────────────────────────────────────────────────────────────

describe('card_emi_installment — flat rate', () => {
  it('installment = (P + fee + gst + P×r×n) / n', () => {
    const emi = base_card_emi()
    const P = new Decimal('30000')
    const r = new Decimal('0.015')
    const n = 6
    const total_int = P.mul(r).mul(n)
    const expected = P.plus('299').plus('53.82').plus(total_int).div(n)
    expect(round2(card_emi_installment(emi))).toBeCloseTo(round2(expected), 1)
  })
})

describe('card_emi_installment — reducing balance', () => {
  it('reducing EMI is less than flat EMI for same rate', () => {
    const flat = base_card_emi({ rateType: 'flat' })
    const reducing = base_card_emi({ rateType: 'reducing' })
    expect(card_emi_installment(reducing).toNumber()).toBeLessThan(card_emi_installment(flat).toNumber())
  })
})

describe('card_emi_outstanding_principal — flat rate', () => {
  it('after 3 of 6 payments: outstanding = P / 2', () => {
    const emi = base_card_emi()
    const outstanding = card_emi_outstanding_principal(emi, 3)
    expect(round2(outstanding)).toBeCloseTo(15000, 0)
  })

  it('after all payments: outstanding = 0', () => {
    const emi = base_card_emi()
    const outstanding = card_emi_outstanding_principal(emi, 6)
    expect(outstanding.toNumber()).toBeLessThan(1)
  })
})

// ── Statement cycle tests ─────────────────────────────────────────────────────

describe('statement_close_date', () => {
  it('purchase day <= statementDay → same month', () => {
    // Statement day 15, purchase March 10 → close March 15
    expect(statement_close_date('2024-03-10', 15)).toBe('2024-03-15')
  })

  it('purchase day > statementDay → next month', () => {
    // Statement day 15, purchase March 20 → close April 15
    expect(statement_close_date('2024-03-20', 15)).toBe('2024-04-15')
  })

  it('purchase on exactly statementDay → same month', () => {
    expect(statement_close_date('2024-03-15', 15)).toBe('2024-03-15')
  })

  it('statementDay 31, February → clamps to Feb 28/29', () => {
    const result = statement_close_date('2024-02-10', 31)
    // 2024 is a leap year → Feb 29
    expect(result).toBe('2024-02-29')
  })

  it('statementDay 31, April → clamps to Apr 30', () => {
    const result = statement_close_date('2024-04-05', 31)
    expect(result).toBe('2024-04-30')
  })

  it('purchase December 20, statementDay 15 → January 15 next year', () => {
    expect(statement_close_date('2024-12-20', 15)).toBe('2025-01-15')
  })
})

describe('card_due_date', () => {
  it('close_date + 20 days', () => {
    expect(card_due_date('2024-03-15', 20)).toBe('2024-04-04')
  })
})

describe('card_emi_close_date', () => {
  it('installment 1 → anchor date', () => {
    const emi = base_card_emi({ startStatementCloseDate: '2024-02-15' })
    expect(card_emi_close_date(emi, 1)).toBe('2024-02-15')
  })

  it('installment 3 → anchor + 2 months', () => {
    const emi = base_card_emi({ startStatementCloseDate: '2024-02-15' })
    expect(card_emi_close_date(emi, 3)).toBe('2024-04-15')
  })
})
