import Decimal from 'decimal.js'
import { addMonths, getDaysInMonth, format, addDays } from 'date-fns'
import { RRule } from 'rrule'
import {
  fd_maturity_date, fd_net_maturity, fd_payout_schedule,
  rd_maturity_date, rd_net_maturity,
  statement_close_date, card_due_date, card_emi_close_date,
} from './finance'
import type {
  Account, CreditCard, Loan, FD, RD, CardEMI, Transaction, IncomeSource,
  FinancialDate, FinancialDateKind, ForecastItem,
} from './types'

export interface MonthSummary {
  year_month: string    // 'YYYY-MM'
  inflows: number
  outflows: number
  opening: number
  closing: number
  has_shortfall: boolean
  items: ForecastItem[]
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function clamp_to_month(year: number, month: number, day: number): string {
  const max_day = getDaysInMonth(new Date(year, month, 1))
  const actual  = Math.min(day, max_day)
  const mm = String(month + 1).padStart(2, '0')
  const dd = String(actual).padStart(2, '0')
  return `${year}-${mm}-${dd}`
}

function in_range(date: string, start: string, end: string): boolean {
  return date >= start && date <= end
}

function rrule_dates_in_range(rrule_str: string, start: string, end: string): string[] {
  try {
    const rule = RRule.fromString(rrule_str)
    const range_start = new Date(start + 'T00:00:00Z')
    const range_end   = new Date(end   + 'T23:59:59Z')
    // Ensure dtstart is at or before range_start so the rule generates dates within the
    // range even when RRule.fromString defaults dtstart to "now" (which may be after the range).
    const ranged = new RRule({ ...rule.origOptions, dtstart: range_start })
    return ranged.between(range_start, range_end, true)
      .map(d => d.toISOString().slice(0, 10))
  } catch {
    return []
  }
}

// ── compute_financial_dates ───────────────────────────────────────────────────

export function compute_financial_dates(
  range_start: string,
  range_end: string,
  accounts: (Account | CreditCard)[],
  loans: Loan[],
  fds: FD[],
  rds: RD[],
  card_emis: CardEMI[],
): FinancialDate[] {
  const results: FinancialDate[] = []

  function add(date: string, kind: FinancialDateKind, source_id: string, amount: string, label: string, account_id: string) {
    if (in_range(date, range_start, range_end)) {
      results.push({ date, kind, sourceId: source_id, amount, status: 'expected', accountId: account_id, label })
    }
  }

  // Loan EMIs
  for (const loan of loans) {
    if (loan.deletedAt) continue
    const start = new Date(loan.startDate)
    const end_month = addMonths(start, loan.tenureMonths)
    let d = new Date(start)
    d = addMonths(d, 1) // first EMI is 1 month after start
    while (d <= end_month) {
      const y = d.getFullYear()
      const m = d.getMonth()
      const date = clamp_to_month(y, m, loan.emiDay)
      add(date, 'loan_emi', loan.id, loan.emiAmount, `${loan.name} EMI`, loan.payingAccountId ?? '')
      d = addMonths(d, 1)
    }
  }

  // RD debits
  for (const rd of rds) {
    if (rd.deletedAt) continue
    for (const inst of rd.installments) {
      if (inst.status === 'scheduled' || inst.status === 'shifted') {
        const date = inst.shiftedToDate ?? inst.date
        add(date, 'rd_debit', rd.id, rd.monthlyInstallment, `${rd.name} RD debit`, rd.debitAccountId ?? '')
      }
    }
  }

  // Card statement closes and due dates
  for (const acc of accounts) {
    if (acc.deletedAt || acc.type !== 'credit_card') continue
    const card = acc as CreditCard
    // Generate statement closes for the range: start from range_start - 1 month to catch the first relevant close
    const range_start_d = new Date(range_start)
    let close_candidate = statement_close_date(
      addMonths(range_start_d, -1).toISOString().slice(0, 10),
      card.statementDay,
    )
    // Advance until we're within or past the range
    for (let i = 0; i < 15; i++) {
      if (close_candidate > range_end) break
      if (close_candidate >= range_start) {
        add(close_candidate, 'card_statement', card.id, '0', `${card.name} statement`, card.id)
        const due = card_due_date(close_candidate, card.dueDay)
        add(due, 'card_due', card.id, '0', `${card.name} payment due`, card.id)
      }
      close_candidate = addMonths(new Date(close_candidate), 1).toISOString().slice(0, 10)
    }
  }

  // FD maturity
  for (const fd of fds) {
    if (fd.deletedAt) continue
    const mat_date = fd_maturity_date(fd)
    if (fd.payoutOption === 'at_maturity') {
      add(mat_date, 'fd_maturity', fd.id, fd_net_maturity(fd).toFixed(2), `${fd.name} FD matures`, '')
    } else {
      // Non-cumulative: payout schedule + principal at maturity
      const { net_per_payout, dates } = fd_payout_schedule(fd)
      for (const d of dates) {
        if (d < mat_date) {
          add(d, 'fd_maturity', fd.id, net_per_payout.toFixed(2), `${fd.name} FD payout`, '')
        }
      }
      add(mat_date, 'fd_maturity', fd.id, fd.principal, `${fd.name} FD principal`, '')
    }
  }

  // RD maturity
  for (const rd of rds) {
    if (rd.deletedAt) continue
    const mat_date = rd_maturity_date(rd)
    add(mat_date, 'rd_maturity', rd.id, rd_net_maturity(rd).toFixed(2), `${rd.name} RD matures`, '')
  }

  // CardEMI installment close dates
  for (const emi of card_emis) {
    if (emi.deletedAt || emi.status !== 'active') continue
    for (let k = 1; k <= emi.tenureMonths; k++) {
      const close_date = card_emi_close_date(emi, k)
      add(close_date, 'card_emi', emi.id, emi.installmentAmount, `EMI installment ${k}/${emi.tenureMonths}`, emi.cardId)
    }
  }

  results.sort((a, b) => a.date.localeCompare(b.date))
  return results
}

// ── compute_forecast ──────────────────────────────────────────────────────────

export function compute_forecast(
  months: number,
  accounts: (Account | CreditCard)[],
  loans: Loan[],
  fds: FD[],
  rds: RD[],
  _card_emis: CardEMI[],
  all_txns: Transaction[],
  income_sources: IncomeSource[],
  today: string,
): ForecastItem[] {
  const items: ForecastItem[] = []

  const range_start = addDays(new Date(today), 1).toISOString().slice(0, 10)
  const range_end   = addMonths(new Date(today), months).toISOString().slice(0, 10)

  function add_item(date: string, source: string, account_id: string, amount: string, label: string, confidence: 'fixed' | 'estimated') {
    if (date >= range_start && date <= range_end) {
      items.push({ date, source, accountId: account_id, amount, confidence, label })
    }
  }

  // Income sources
  for (const src of income_sources) {
    if (src.deletedAt) continue
    if (src.type === 'fixed') {
      const dates = rrule_dates_in_range(src.rruleString, range_start, range_end)
      for (const d of dates) {
        add_item(d, src.id, '', src.expectedAmount, src.name, 'fixed')
      }
    } else {
      // Variable: estimate from last 6 months' income transactions matching name
      const six_months_ago = addMonths(new Date(today), -6).toISOString().slice(0, 10)
      const monthly_totals: Record<string, Decimal> = {}
      for (const tx of all_txns) {
        if (tx.type !== 'income' || tx.date < six_months_ago || tx.date > today) continue
        if (tx.category?.toLowerCase() !== src.name.toLowerCase() &&
            tx.note?.toLowerCase() !== src.name.toLowerCase()) continue
        const ym = tx.date.slice(0, 7)
        monthly_totals[ym] = (monthly_totals[ym] ?? new Decimal(0)).plus(tx.amount)
      }
      const totals = Object.values(monthly_totals)
      if (totals.length >= 2) {
        const safe_estimate = Decimal.min(...totals)
        const dates = rrule_dates_in_range(src.rruleString, range_start, range_end)
        for (const d of dates) {
          add_item(d, src.id, '', safe_estimate.toFixed(2), src.name, 'estimated')
        }
      }
    }
  }

  // Loan EMIs (outflow — negative amount)
  for (const loan of loans) {
    if (loan.deletedAt) continue
    // Last EMI falls on emiDay of the month that is tenureMonths after startDate
    const last_emi_month = addMonths(new Date(loan.startDate), loan.tenureMonths)
    const loan_end = clamp_to_month(
      last_emi_month.getFullYear(),
      last_emi_month.getMonth(),
      loan.emiDay,
    )
    if (loan_end < range_start) continue
    let d = addMonths(new Date(loan.startDate), 1)
    while (d.toISOString().slice(0, 10) <= range_end) {
      const y = d.getFullYear()
      const m = d.getMonth()
      const date = clamp_to_month(y, m, loan.emiDay)
      if (date >= range_start && date <= loan_end) {
        add_item(date, loan.id, loan.payingAccountId ?? '', `-${loan.emiAmount}`, `${loan.name} EMI`, 'fixed')
      }
      d = addMonths(d, 1)
    }
  }

  // RD debits (outflow)
  for (const rd of rds) {
    if (rd.deletedAt) continue
    for (const inst of rd.installments) {
      if (inst.status !== 'scheduled' && inst.status !== 'shifted') continue
      const date = inst.shiftedToDate ?? inst.date
      if (date >= range_start && date <= range_end) {
        add_item(date, rd.id, rd.debitAccountId ?? '', `-${rd.monthlyInstallment}`, `${rd.name} RD`, 'fixed')
      }
    }
  }

  // FD maturity and payouts (inflow)
  for (const fd of fds) {
    if (fd.deletedAt) continue
    const mat_date = fd_maturity_date(fd)
    if (fd.payoutOption === 'at_maturity') {
      add_item(mat_date, fd.id, '', fd_net_maturity(fd).toFixed(2), `${fd.name} FD maturity`, 'fixed')
    } else {
      const { net_per_payout, dates } = fd_payout_schedule(fd)
      for (const d of dates) {
        if (d < mat_date) {
          add_item(d, fd.id, '', net_per_payout.toFixed(2), `${fd.name} FD payout`, 'fixed')
        }
      }
      add_item(mat_date, fd.id, '', fd.principal, `${fd.name} FD principal`, 'fixed')
    }
  }

  // RD maturity (inflow)
  for (const rd of rds) {
    if (rd.deletedAt) continue
    const mat_date = rd_maturity_date(rd)
    add_item(mat_date, rd.id, '', rd_net_maturity(rd).toFixed(2), `${rd.name} RD maturity`, 'fixed')
  }

  // Credit card bills (outflow on due date, estimated from last 3 statement cycles)
  for (const acc of accounts) {
    if (acc.deletedAt || acc.type !== 'credit_card') continue
    const card = acc as CreditCard

    // Find the upcoming (not-yet-closed) statement date so we can walk backwards
    const upcoming_close = statement_close_date(today, card.statementDay)

    // Average spend across the last 3 closed cycles
    let cycle_total = 0
    let cycle_count = 0
    for (let k = 1; k <= 3; k++) {
      const close      = addMonths(new Date(upcoming_close), -k).toISOString().slice(0, 10)
      const prev_close = addMonths(new Date(close), -1).toISOString().slice(0, 10)
      const spend      = all_txns
        .filter(t => t.accountId === card.id && t.type === 'expense' &&
                     t.date > prev_close && t.date <= close)
        .reduce((s, t) => s + parseFloat(t.amount), 0)
      if (spend > 0) { cycle_total += spend; cycle_count++ }
    }
    if (cycle_count === 0) continue
    const estimated_bill = cycle_total / cycle_count

    // Emit an outflow for every due date in the forecast window.
    // Start one cycle before the upcoming close to include the already-billed
    // statement whose due date may still be in the future.
    let close_iter = addMonths(new Date(upcoming_close), -1)
    for (let i = 0; i < 15; i++) {
      const close_str = close_iter.toISOString().slice(0, 10)
      if (close_str > range_end) break
      const due = card_due_date(close_str, card.dueDay)
      add_item(due, card.id, '', `-${estimated_bill.toFixed(2)}`, `${card.name} bill`, 'estimated')
      close_iter = addMonths(close_iter, 1)
    }
  }

  items.sort((a, b) => a.date.localeCompare(b.date))
  return items
}

// ── monthly_summary ───────────────────────────────────────────────────────────

export function monthly_summary(
  items: ForecastItem[],
  start_balance: number,
  months_count: number,
  today: string,
): MonthSummary[] {
  const summaries: MonthSummary[] = []
  let running = start_balance

  for (let i = 0; i < months_count; i++) {
    const month_date = addMonths(new Date(today), i + 1)
    const ym = format(month_date, 'yyyy-MM')

    const month_items = items.filter(it => it.date.startsWith(ym))
    let inflows  = 0
    let outflows = 0
    for (const it of month_items) {
      const amt = parseFloat(it.amount)
      if (amt >= 0) inflows  += amt
      else          outflows += Math.abs(amt)
    }

    const opening = running
    const closing = opening + inflows - outflows
    running = closing

    summaries.push({
      year_month:    ym,
      inflows,
      outflows,
      opening,
      closing,
      has_shortfall: closing < 0,
      items:         month_items,
    })
  }

  return summaries
}
