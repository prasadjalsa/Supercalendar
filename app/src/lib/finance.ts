import Decimal from 'decimal.js'
import { addMonths, addDays, differenceInDays, getDaysInMonth } from 'date-fns'
import type { FD, RD, Loan, CardEMI, LoanPrepayment, LoanRateChange, LoanEmiHoliday } from './types'

// ── FD tenure helpers ─────────────────────────────────────────────────────────

// Returns the maturity date for an FD based on whichever tenure field is set.
export function fd_maturity_date(fd: FD): string {
  if (fd.maturityDate) return fd.maturityDate
  const start = new Date(fd.startDate)
  if (fd.tenureDays != null) {
    return addDays(start, fd.tenureDays).toISOString().slice(0, 10)
  }
  return addMonths(start, fd.tenureMonths!).toISOString().slice(0, 10)
}

// Returns tenure in fractional years for compound-interest exponent.
// When tenureMonths is set, use it directly (bank counts quarters by months,
// not days) to avoid leap-year distortion.  Only fall back to days when
// tenure is expressed as a day count or as a fixed maturity date.
export function fd_tenure_years(fd: FD): Decimal {
  if (fd.tenureMonths != null) {
    return new Decimal(fd.tenureMonths).div(12)
  }
  const start = new Date(fd.startDate)
  const end = new Date(fd_maturity_date(fd))
  const days = differenceInDays(end, start)
  return new Decimal(days).div(365)
}

// ── FD interest math ──────────────────────────────────────────────────────────

// Gross maturity amount for a cumulative FD (payoutOption === 'at_maturity').
// Uses the compounding field to determine the compounding frequency.
export function fd_gross_maturity(fd: FD): Decimal {
  const P = new Decimal(fd.principal)
  const r = new Decimal(fd.interestRate)
  const t = fd_tenure_years(fd)

  switch (fd.compounding) {
    case 'monthly':
      // M = P × (1 + r/1200)^(12t)
      return P.mul(r.div(1200).plus(1).pow(t.mul(12)))
    case 'half_yearly':
      // M = P × (1 + r/200)^(2t)
      return P.mul(r.div(200).plus(1).pow(t.mul(2)))
    case 'annual':
      // M = P × (1 + r/100)^t
      return P.mul(r.div(100).plus(1).pow(t))
    case 'quarterly':
    case 'cumulative':
    default:
      // M = P × (1 + r/400)^(4t) — quarterly is the Indian bank default
      return P.mul(r.div(400).plus(1).pow(t.mul(4)))
  }
}

// Net maturity amount after TDS for a cumulative FD.
export function fd_net_maturity(fd: FD): Decimal {
  const P = new Decimal(fd.principal)
  const gross = fd_gross_maturity(fd)
  const gross_interest = gross.minus(P)
  const tds_rate = new Decimal(fd.tdsRate).div(100)
  const tds = gross_interest.mul(tds_rate)
  return gross.minus(tds)
}

// Net maturity amount for a premature FD withdrawal (penalty reduces the rate).
export function fd_premature_net(fd: FD, withdrawal_date: string): Decimal {
  const P = new Decimal(fd.principal)
  const penalty = new Decimal(fd.prematureWithdrawalPenalty)
  const effective_rate = Decimal.max(0, new Decimal(fd.interestRate).minus(penalty))
  const days = differenceInDays(new Date(withdrawal_date), new Date(fd.startDate))
  const t = new Decimal(days).div(365)

  // Use quarterly compounding for premature calculation regardless of compounding field
  let gross: Decimal
  switch (fd.compounding) {
    case 'monthly':
      gross = P.mul(effective_rate.div(1200).plus(1).pow(t.mul(12)))
      break
    case 'half_yearly':
      gross = P.mul(effective_rate.div(200).plus(1).pow(t.mul(2)))
      break
    case 'annual':
      gross = P.mul(effective_rate.div(100).plus(1).pow(t))
      break
    default:
      gross = P.mul(effective_rate.div(400).plus(1).pow(t.mul(4)))
  }
  const gross_interest = gross.minus(P)
  const tds = gross_interest.mul(new Decimal(fd.tdsRate).div(100))
  return gross.minus(tds)
}

// Net periodic payout for a non-cumulative FD (payoutOption === 'monthly' | 'quarterly').
// Returns [net_per_payout, payout_dates[]] where payout_dates are ISO date strings.
export function fd_payout_schedule(fd: FD): { net_per_payout: Decimal; dates: string[] } {
  const P = new Decimal(fd.principal)
  const r = new Decimal(fd.interestRate)
  const periods_per_year = fd.payoutOption === 'monthly' ? 12 : 4
  const gross = P.mul(r).div(100 * periods_per_year)
  const tds = gross.mul(new Decimal(fd.tdsRate).div(100))
  const net_per_payout = gross.minus(tds)

  const maturity = fd_maturity_date(fd)
  const dates: string[] = []
  let current = new Date(fd.startDate)
  const months_per_period = fd.payoutOption === 'monthly' ? 1 : 3
  while (true) {
    current = addMonths(current, months_per_period)
    const iso = current.toISOString().slice(0, 10)
    dates.push(iso)
    if (iso >= maturity) break
  }

  return { net_per_payout, dates }
}

// ── RD maturity math ──────────────────────────────────────────────────────────

// Returns net maturity for an RD based on the actual installment statuses.
// Uses the standard Indian bank quarterly-compounding formula.
export function rd_net_maturity(rd: RD): Decimal {
  const R = new Decimal(rd.monthlyInstallment)
  const r = new Decimal(rd.interestRate)
  const n = rd.tenureMonths

  // Monthly growth factor derived from quarterly compounding rate
  const q = r.div(400).plus(1).pow(new Decimal(1).div(3))

  // Sum contributions from each non-missed installment
  const sorted = [...rd.installments].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  )

  let actual_base = new Decimal(0)
  for (let k = 0; k < n; k++) {
    const installment = sorted[k]
    if (!installment || installment.status === 'missed') continue
    // Installment at position k+1 (1-based) earns interest for n-k months
    const months_earning = n - k
    actual_base = actual_base.plus(R.mul(q.pow(months_earning)))
  }

  // Deduct penalty for each missed installment
  const n_missed = sorted.filter(i => i.status === 'missed').length
  const penalty_rate = new Decimal(rd.penaltyRate).div(100)
  const total_penalty = R.mul(penalty_rate).mul(n_missed)

  return Decimal.max(0, actual_base.minus(total_penalty))
}

// Returns the maturity date for an RD.
export function rd_maturity_date(rd: RD): string {
  return addMonths(new Date(rd.startDate), rd.tenureMonths).toISOString().slice(0, 10)
}

// ── Loan math ─────────────────────────────────────────────────────────────────

export interface AmortizationRow {
  month: number          // 1-based
  date: string           // ISO date of payment
  opening_balance: Decimal
  emi: Decimal
  interest: Decimal
  principal: Decimal
  closing_balance: Decimal
}

// Builds the full amortization schedule, applying prepayments, rate changes and holidays.
export function loan_amortize(loan: Loan): AmortizationRow[] {
  const rows: AmortizationRow[] = []
  let balance = new Decimal(loan.principal)
  let r = new Decimal(loan.interestRate).div(1200)
  let n_remaining = loan.tenureMonths
  let emi = loan_emi(balance, r, n_remaining)

  const start = new Date(loan.startDate)
  let current_date = addMonths(start, 1)
  current_date = set_emi_day(current_date, loan.emiDay)

  // Sort all events by date for sequential processing
  const prepayments: LoanPrepayment[] = [...loan.prepayments].sort(
    (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
  )
  const rate_changes: LoanRateChange[] = [...loan.rateChanges].sort(
    (a, b) => new Date(a.fromDate).getTime() - new Date(b.fromDate).getTime()
  )
  const holidays: LoanEmiHoliday[] = [...loan.emiHolidays].sort(
    (a, b) => new Date(a.fromDate).getTime() - new Date(b.fromDate).getTime()
  )

  let month = 1
  const max_months = loan.tenureMonths + 120  // safety cap

  while (balance.greaterThan('0.005') && month <= max_months) {
    const date_str = current_date.toISOString().slice(0, 10)

    // Apply rate change if one takes effect before this payment
    for (const rc of rate_changes) {
      if (rc.fromDate <= date_str) {
        const new_r = new Decimal(rc.newRate).div(1200)
        // Tenure stays same, EMI changes
        emi = loan_emi(balance, new_r, n_remaining)
        r = new_r
        // Remove applied change to avoid re-applying
        rate_changes.splice(rate_changes.indexOf(rc), 1)
        break
      }
    }

    // Check if inside a holiday
    const in_holiday = holidays.find(h => h.fromDate <= date_str && h.toDate >= date_str)
    if (in_holiday) {
      // Interest accrues, no payment — advance one month
      balance = balance.mul(r.plus(1))
      n_remaining++  // extend tenure by one month
      current_date = addMonths(current_date, 1)
      current_date = set_emi_day(current_date, loan.emiDay)
      month++
      continue
    }

    // Apply prepayment if one falls before this payment date
    for (const pp of prepayments) {
      if (pp.date <= date_str) {
        const pp_amount = new Decimal(pp.amount)
        const new_balance = Decimal.max(0, balance.minus(pp_amount))
        if (pp.reduceTenure) {
          n_remaining = loan_remaining_months(new_balance, r, emi)
        } else {
          emi = loan_emi(new_balance, r, n_remaining)
        }
        balance = new_balance
        prepayments.splice(prepayments.indexOf(pp), 1)
        break
      }
    }

    if (balance.lessThanOrEqualTo('0.005')) break

    const interest = balance.mul(r)
    const actual_emi = Decimal.min(emi, balance.plus(interest))
    const principal = actual_emi.minus(interest)
    const closing = balance.minus(principal)

    rows.push({
      month,
      date: date_str,
      opening_balance: balance,
      emi: actual_emi,
      interest,
      principal,
      closing_balance: Decimal.max(0, closing),
    })

    balance = Decimal.max(0, closing)
    n_remaining--
    current_date = addMonths(current_date, 1)
    current_date = set_emi_day(current_date, loan.emiDay)
    month++
  }

  return rows
}

// Standard EMI formula: P × r × (1+r)^n / ((1+r)^n - 1)
export function loan_emi(principal: Decimal, monthly_rate: Decimal, tenure_months: number): Decimal {
  if (monthly_rate.isZero()) return principal.div(tenure_months)
  const factor = monthly_rate.plus(1).pow(tenure_months)
  return principal.mul(monthly_rate).mul(factor).div(factor.minus(1))
}

// Number of remaining months needed to pay off balance with given EMI and rate.
function loan_remaining_months(balance: Decimal, r: Decimal, emi: Decimal): number {
  if (r.isZero()) return Math.ceil(balance.div(emi).toNumber())
  const ratio = emi.div(emi.minus(balance.mul(r)))
  return Math.ceil(ratio.ln().div(r.plus(1).ln()).toNumber())
}

function set_emi_day(date: Date, day: number): Date {
  const max_day = getDaysInMonth(new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1)))
  const actual  = Math.min(day, max_day)
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), actual))
}

// ── CardEMI math ──────────────────────────────────────────────────────────────

// Computes the monthly installment for a new card EMI conversion.
export function card_emi_installment(emi: CardEMI): Decimal {
  const P = new Decimal(emi.principal)
  const fee = new Decimal(emi.processingFee)
  const gst = new Decimal(emi.gst)
  const r = new Decimal(emi.interestRate).div(100)  // monthly decimal
  const n = emi.tenureMonths

  if (emi.rateType === 'flat') {
    const total_interest = P.mul(r).mul(n)
    return P.plus(fee).plus(gst).plus(total_interest).div(n)
  }

  // Reducing balance — same as loan EMI but rate is already monthly
  const base = P.plus(fee).plus(gst)
  return loan_emi(base, r, n)
}

// Outstanding principal after k paid installments (for foreclosure calculation).
export function card_emi_outstanding_principal(emi: CardEMI, paid_count: number): Decimal {
  const P = new Decimal(emi.principal)
  const n = emi.tenureMonths

  if (emi.rateType === 'flat') {
    return P.minus(P.div(n).mul(paid_count))
  }

  // Reducing balance: use loan amortization
  const r = new Decimal(emi.interestRate).div(100)
  let balance = P
  for (let k = 0; k < paid_count && balance.greaterThan(0); k++) {
    const interest = balance.mul(r)
    const installment = card_emi_installment(emi)
    balance = balance.minus(installment.minus(interest))
  }
  return Decimal.max(0, balance)
}

// ── Credit card statement cycle ───────────────────────────────────────────────

// Returns the ISO date string of the statement close date that a purchase falls into.
export function statement_close_date(purchase_date: string, statement_day: number): string {
  const d = new Date(purchase_date)
  const day        = d.getUTCDate()
  const year       = d.getUTCFullYear()
  const month      = d.getUTCMonth()  // 0-based

  let close_year: number
  let close_month: number  // 0-based

  if (day <= statement_day) {
    close_year  = year
    close_month = month
  } else {
    // Advance one month, handling December → January
    close_month = (month + 1) % 12
    close_year  = month === 11 ? year + 1 : year
  }

  // Clamp statement_day to the actual number of days in the target month
  // (do this BEFORE constructing the Date to avoid JS date overflow).
  const days_in_month = getDaysInMonth(new Date(close_year, close_month, 1))
  const actual_day    = Math.min(statement_day, days_in_month)

  const mm  = String(close_month + 1).padStart(2, '0')
  const dd  = String(actual_day).padStart(2, '0')
  return `${close_year}-${mm}-${dd}`
}

// Returns the due date given a statement close date and dueDay (days after close).
export function card_due_date(close_date: string, due_day: number): string {
  return addDays(new Date(close_date), due_day).toISOString().slice(0, 10)
}

// Returns the statement close date for installment N of a CardEMI (1-based).
export function card_emi_close_date(emi: CardEMI, installment_n: number): string {
  const anchor = new Date(emi.startStatementCloseDate)
  return addMonths(anchor, installment_n - 1).toISOString().slice(0, 10)
}
