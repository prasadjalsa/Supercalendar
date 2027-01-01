import { addMonths, getDaysInMonth, addDays } from 'date-fns'
import { RRule } from 'rrule'
import {
  fd_maturity_date, fd_net_maturity, fd_payout_schedule,
  rd_maturity_date, rd_net_maturity,
  statement_close_date, card_due_date, card_emi_close_date,
} from './finance'
import type {
  Account, CreditCard, Loan, FD, RD, CardEMI, IncomeSource, Investment, Bill,
  Insurance, Subscription,
  FinancialDate, FinancialDateKind, FinancialDateStatus, ForecastItem,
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
  const max_day = getDaysInMonth(new Date(Date.UTC(year, month, 1)))
  const actual  = Math.min(day, max_day)
  const mm = String(month + 1).padStart(2, '0')
  const dd = String(actual).padStart(2, '0')
  return `${year}-${mm}-${dd}`
}

// Step in months per bill/SIP cycle (excludes 'custom')
const CYCLE_MONTHS: Record<string, number> = { monthly: 1, quarterly: 3, half_yearly: 6, yearly: 12 }

// Step in months per insurance frequency
const INS_FREQ_MONTHS: Record<string, number> = { monthly: 1, quarterly: 3, half_yearly: 6, annual: 12 }

// Step in months per subscription cycle (weekly handled separately)
const SUB_CYCLE_MONTHS: Record<string, number> = { monthly: 1, quarterly: 3, annual: 12 }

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
  bills: Bill[] = [],
  investments: Investment[] = [],
  income_sources: IncomeSource[] = [],
  insurances: Insurance[] = [],
  subscriptions: Subscription[] = [],
): FinancialDate[] {
  const results: FinancialDate[] = []

  function add(date: string, kind: FinancialDateKind, source_id: string, amount: string, label: string, account_id: string, status: FinancialDateStatus = 'expected') {
    if (in_range(date, range_start, range_end)) {
      results.push({ date, kind, sourceId: source_id, amount, status, accountId: account_id, label })
    }
  }

  // Loan EMIs
  for (const loan of loans) {
    if (loan.deletedAt) continue
    const start = new Date(loan.startDate)
    // tenureMonths === 0 means open-ended — show EMIs for the full range
    let end_date: string
    if (loan.tenureMonths > 0) {
      let ey = start.getUTCFullYear(), em = start.getUTCMonth() + loan.tenureMonths
      while (em > 11) { em -= 12; ey++ }
      end_date = loan.lastEmiDateOverride ?? clamp_to_month(ey, em, loan.emiDay)
    } else {
      end_date = range_end
    }
    let y = start.getUTCFullYear(), m = start.getUTCMonth() + 1
    if (m > 11) { m = 0; y++ }
    while (clamp_to_month(y, m, loan.emiDay) <= end_date) {
      const date = clamp_to_month(y, m, loan.emiDay)
      if (in_range(date, range_start, end_date)) {
        const status: FinancialDateStatus = loan.paidDates?.includes(date) ? 'paid' : 'expected'
        add(date, 'loan_emi', loan.id, loan.emiAmount, `${loan.name} EMI`, loan.payingAccountId ?? '', status)
      }
      m++; if (m > 11) { m = 0; y++ }
    }
  }

  // RD debits — include paid and missed so hollow dots appear for completed installments
  for (const rd of rds) {
    if (rd.deletedAt) continue
    for (const inst of rd.installments) {
      const date = inst.shiftedToDate ?? inst.date
      if (inst.status === 'scheduled' || inst.status === 'shifted') {
        add(date, 'rd_debit', rd.id, rd.monthlyInstallment, `${rd.name} RD debit`, rd.debitAccountId ?? '')
      } else if (inst.status === 'paid') {
        add(date, 'rd_debit', rd.id, rd.monthlyInstallment, `${rd.name} RD debit`, rd.debitAccountId ?? '', 'paid')
      } else if (inst.status === 'missed') {
        add(date, 'rd_debit', rd.id, rd.monthlyInstallment, `${rd.name} RD debit`, rd.debitAccountId ?? '', 'missed')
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
    // Advance until we're past the range. The due date is checked independently because it
    // always falls 15–30 days after the close — in the next month. We start one month early
    // so the due date from last month's close is captured in the current range.
    // Determine if the last known statement is paid so we can mark it on the calendar
    const known_due = card.lastStatementCloseDate
      ? card_due_date(card.lastStatementCloseDate, card.dueDay)
      : null
    const billed = parseFloat(card.lastStatementAmount ?? '0')
    const paid   = parseFloat(card.lastStatementPaid  ?? '0')
    const is_last_statement_paid = billed > 0 && paid >= billed

    for (let i = 0; i < 15; i++) {
      const due = card_due_date(close_candidate, card.dueDay)
      if (close_candidate > range_end && due > range_end) break
      if (close_candidate >= range_start) {
        add(close_candidate, 'card_statement', card.id, '0', `${card.name} statement`, card.id)
      }
      // Use the actual statement amount for the known due date; '0' (unknown) for future ones
      const due_amount = known_due === due ? (billed > 0 ? billed.toFixed(2) : '0') : '0'
      const due_status = known_due === due && is_last_statement_paid ? 'paid' : 'expected'
      add(due, 'card_due', card.id, due_amount, `${card.name} payment due`, card.id, due_status as FinancialDateStatus)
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

  // Bill due dates
  for (const bill of bills) {
    if (bill.deletedAt) continue
    // One-time bill: single occurrence on customStartDate
    if (bill.cycle === 'one_time') {
      if (!bill.customStartDate) continue
      const date = bill.customStartDate
      if (date >= range_start && date <= range_end) {
        const year_month = date.slice(0, 7)
        const bill_status = bill.monthlyStatus?.find(s => s.yearMonth === year_month)
        const status: FinancialDateStatus = bill_status?.paid ? 'paid' : 'expected'
        add(date, 'bill_due', bill.id, bill.amount, `${bill.name} due`, bill.accountId, status)
      }
      continue
    }
    // Custom cycle uses a full start date + day interval instead of dueDay
    if (bill.cycle === 'custom') {
      if (!bill.customStartDate || !bill.customDays || bill.customDays <= 0) continue
      let d = new Date(bill.customStartDate + 'T12:00:00')
      const rs_ms = new Date(range_start + 'T12:00:00').getTime()
      if (d.getTime() < rs_ms) {
        const days_behind = Math.floor((rs_ms - d.getTime()) / 86_400_000)
        const steps = Math.max(0, Math.floor(days_behind / bill.customDays) - 1)
        d = addDays(d, steps * bill.customDays)
      }
      for (let i = 0; i < 500; i++) {
        const date = d.toISOString().slice(0, 10)
        if (date > range_end) break
        if (date >= range_start) {
          const year_month = date.slice(0, 7)
          const bill_status = bill.monthlyStatus?.find(s => s.yearMonth === year_month)
          const status: FinancialDateStatus = bill_status?.paid ? 'paid' : 'expected'
          add(date, 'bill_due', bill.id, bill.amount, `${bill.name} due`, bill.accountId, status)
        }
        d = addDays(d, bill.customDays)
      }
      continue
    }

    if (bill.dueDay === null) continue
    const step = CYCLE_MONTHS[bill.cycle ?? 'monthly']

    if (step === 1) {
      // Monthly: start from range_start's month
      const rs_d = new Date(range_start)
      let y = rs_d.getUTCFullYear(), m = rs_d.getUTCMonth()
      for (let i = 0; i < 15; i++) {
        const date = clamp_to_month(y, m, bill.dueDay)
        if (date > range_end) break
        if (date >= range_start) {
          const year_month = date.slice(0, 7)
          const bill_status = bill.monthlyStatus?.find(s => s.yearMonth === year_month)
          const status: FinancialDateStatus = bill_status?.paid ? 'paid' : 'expected'
          add(date, 'bill_due', bill.id, bill.amount, `${bill.name} due`, bill.accountId, status)
        }
        m++; if (m > 11) { m = 0; y++ }
      }
    } else {
      // Quarterly/half-yearly/yearly: anchor on dueMonth so dates are stable regardless of view
      const anchor_m = (bill.dueMonth ?? 1) - 1  // 0-based
      // Start 1 year before range_start so we never miss the first in-range occurrence
      const rs_d = new Date(range_start)
      let y = rs_d.getUTCFullYear() - 1, m = anchor_m
      for (let i = 0; i < 20; i++) {
        const date = clamp_to_month(y, m, bill.dueDay)
        if (date > range_end) break
        if (date >= range_start) {
          const year_month = date.slice(0, 7)
          const bill_status = bill.monthlyStatus?.find(s => s.yearMonth === year_month)
          const status: FinancialDateStatus = bill_status?.paid ? 'paid' : 'expected'
          add(date, 'bill_due', bill.id, bill.amount, `${bill.name} due`, bill.accountId, status)
        }
        m += step
        while (m > 11) { m -= 12; y++ }
      }
    }
  }

  // SIP debits
  for (const inv of investments) {
    if (inv.deletedAt || inv.type !== 'sip' || !inv.sipDay || !inv.monthlyAmount) continue
    const range_start_d = new Date(range_start)
    let y = range_start_d.getUTCFullYear(), m = range_start_d.getUTCMonth()
    for (let i = 0; i < 15; i++) {
      const date = clamp_to_month(y, m, inv.sipDay)
      if (date > range_end) break
      if (date >= range_start) {
        add(date, 'sip', inv.id, inv.monthlyAmount, `${inv.name} SIP`, inv.accountId ?? '')
      }
      m++; if (m > 11) { m = 0; y++ }
    }
  }

  // Income dates
  for (const src of income_sources) {
    if (src.deletedAt) continue
    const dates = rrule_dates_in_range(src.rruleString, range_start, range_end)
    for (const date of dates) {
      const ym     = date.slice(0, 7)
      const logged = src.monthlyStatus?.find(s => s.yearMonth === ym)
      const amount = logged?.actualAmount ?? src.expectedAmount
      const status: FinancialDateStatus = logged ? 'paid' : 'expected'
      add(date, 'income', src.id, amount, src.name, '', status)
    }
  }

  // Insurance premiums
  for (const ins of insurances) {
    if (ins.deletedAt) continue
    const step = INS_FREQ_MONTHS[ins.frequency] ?? 12
    let d = new Date(ins.nextDueDate + 'T12:00:00')
    for (let guard = 0; guard < 100 && d.toISOString().slice(0, 10) < range_start; guard++) {
      d = addMonths(d, step)
    }
    for (let i = 0; i < 50; i++) {
      const date = d.toISOString().slice(0, 10)
      if (date > range_end) break
      add(date, 'insurance_premium', ins.id, ins.premium, `${ins.name} premium`, '')
      d = addMonths(d, step)
    }
  }

  // Subscription renewals
  for (const sub of subscriptions) {
    if (sub.deletedAt) continue
    const is_weekly = sub.cycle === 'weekly'
    const step = is_weekly ? 7 : (SUB_CYCLE_MONTHS[sub.cycle] ?? 1)
    let d = new Date(sub.renewalDate + 'T12:00:00')
    for (let guard = 0; guard < 200 && d.toISOString().slice(0, 10) < range_start; guard++) {
      d = is_weekly ? addDays(d, step) : addMonths(d, step)
    }
    for (let i = 0; i < 100; i++) {
      const date = d.toISOString().slice(0, 10)
      if (date > range_end) break
      add(date, 'subscription_renewal', sub.id, sub.amount, `${sub.name} renewal`, sub.accountId ?? '')
      d = is_weekly ? addDays(d, step) : addMonths(d, step)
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
  income_sources: IncomeSource[],
  today: string,
  investments: Investment[] = [],
  bills: Bill[] = [],
  insurances: Insurance[] = [],
  subscriptions: Subscription[] = [],
): ForecastItem[] {
  const items: ForecastItem[] = []

  const range_start = addDays(new Date(today), 1).toISOString().slice(0, 10)
  const range_end   = addMonths(new Date(today), months).toISOString().slice(0, 10)

  function add_item(date: string, source: string, account_id: string, amount: string, label: string, confidence: 'fixed' | 'estimated') {
    if (date >= range_start && date <= range_end) {
      items.push({ date, source, accountId: account_id, amount, confidence, label })
    }
  }

  // CC bills — current known billed amount not yet fully paid, due on the bill due date
  for (const acc of accounts) {
    if (acc.deletedAt || acc.type !== 'credit_card') continue
    const card      = acc as CreditCard
    const billed    = parseFloat(card.lastStatementAmount ?? '0')
    const paid      = parseFloat(card.lastStatementPaid  ?? '0')
    const remaining = billed - paid
    if (remaining <= 0 || !card.lastStatementCloseDate) continue
    const due_date  = card_due_date(card.lastStatementCloseDate, card.dueDay)
    add_item(due_date, card.id, card.payingAccountId ?? '', `-${remaining.toFixed(2)}`, `${card.name} bill due`, 'fixed')
  }

  // Income sources
  for (const src of income_sources) {
    if (src.deletedAt) continue
    const dates = rrule_dates_in_range(src.rruleString, range_start, range_end)
    const confidence: 'fixed' | 'estimated' = src.type === 'fixed' ? 'fixed' : 'estimated'
    for (const d of dates) {
      const ym = d.slice(0, 7)
      // Skip months already logged — money already received, don't double-count in forecast
      if (src.monthlyStatus?.find(s => s.yearMonth === ym)) continue
      const override = src.monthlyOverrides?.find(o => o.yearMonth === ym)
      const amount = override ? override.amount : src.expectedAmount
      add_item(d, src.id, '', amount, src.name, confidence)
    }
  }

  // Loan EMIs (outflow — negative amount)
  for (const loan of loans) {
    if (loan.deletedAt) continue
    const start = new Date(loan.startDate)
    let loan_end: string
    if (loan.tenureMonths > 0) {
      let ey = start.getUTCFullYear(), em = start.getUTCMonth() + loan.tenureMonths
      while (em > 11) { em -= 12; ey++ }
      loan_end = loan.lastEmiDateOverride ?? clamp_to_month(ey, em, loan.emiDay)
      if (loan_end < range_start) continue
    } else {
      loan_end = range_end
    }
    let y = start.getUTCFullYear(), m = start.getUTCMonth() + 1
    if (m > 11) { m = 0; y++ }
    while (clamp_to_month(y, m, loan.emiDay) <= range_end) {
      const date = clamp_to_month(y, m, loan.emiDay)
      if (date >= range_start && date <= loan_end && !loan.paidDates?.includes(date)) {
        add_item(date, loan.id, loan.payingAccountId ?? '', `-${loan.emiAmount}`, `${loan.name} EMI`, 'fixed')
      }
      m++; if (m > 11) { m = 0; y++ }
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

  // SIP monthly debits (outflow)
  for (const inv of investments) {
    if (inv.deletedAt || inv.type !== 'sip' || inv.monthlyAmount === null || inv.sipDay === null) continue
    const today_d = new Date(today)
    let y = today_d.getUTCFullYear(), m = today_d.getUTCMonth() + 1
    if (m > 11) { m = 0; y++ }
    while (clamp_to_month(y, m, inv.sipDay) <= range_end) {
      const date = clamp_to_month(y, m, inv.sipDay)
      if (date >= range_start && date <= range_end) {
        add_item(date, inv.id, inv.accountId ?? '', `-${inv.monthlyAmount}`, `${inv.name} SIP`, 'fixed')
      }
      m++; if (m > 11) { m = 0; y++ }
    }
  }

  // Bill outflows — skip months already marked paid
  for (const bill of bills) {
    if (bill.deletedAt) continue

    if (bill.cycle === 'one_time') {
      if (!bill.customStartDate) continue
      const date = bill.customStartDate
      if (date >= range_start && date <= range_end) {
        const ym = date.slice(0, 7)
        const is_paid = bill.monthlyStatus?.some(s => s.yearMonth === ym && s.paid) ?? false
        if (!is_paid) {
          add_item(date, bill.id, bill.accountId ?? '', `-${bill.amount}`, bill.name, 'fixed')
        }
      }
      continue
    }

    if (bill.cycle === 'custom') {
      if (!bill.customStartDate || !bill.customDays || bill.customDays <= 0) continue
      let d = new Date(bill.customStartDate + 'T12:00:00')
      const rs_ms = new Date(range_start + 'T12:00:00').getTime()
      if (d.getTime() < rs_ms) {
        const days_behind = Math.floor((rs_ms - d.getTime()) / 86_400_000)
        const steps = Math.max(0, Math.floor(days_behind / bill.customDays) - 1)
        d = addDays(d, steps * bill.customDays)
      }
      for (let i = 0; i < 500; i++) {
        const date = d.toISOString().slice(0, 10)
        if (date > range_end) break
        if (date >= range_start) {
          const ym = date.slice(0, 7)
          const is_paid = bill.monthlyStatus?.some(s => s.yearMonth === ym && s.paid) ?? false
          if (!is_paid) {
            add_item(date, bill.id, bill.accountId ?? '', `-${bill.amount}`, bill.name, 'fixed')
          }
        }
        d = addDays(d, bill.customDays)
      }
      continue
    }

    if (bill.dueDay === null) continue
    const step = CYCLE_MONTHS[bill.cycle ?? 'monthly']

    if (step === 1) {
      // Monthly: start from today's month
      const today_d = new Date(today)
      let y = today_d.getUTCFullYear(), m = today_d.getUTCMonth()
      for (let i = 0; i < 15; i++) {
        const ym   = `${y}-${String(m + 1).padStart(2, '0')}`
        const date = clamp_to_month(y, m, bill.dueDay)
        if (date > range_end) break
        if (date >= range_start) {
          const is_paid = bill.monthlyStatus?.some(s => s.yearMonth === ym && s.paid) ?? false
          if (!is_paid) {
            add_item(date, bill.id, bill.accountId ?? '', `-${bill.amount}`, bill.name, 'fixed')
          }
        }
        m++; if (m > 11) { m = 0; y++ }
      }
    } else {
      // Quarterly/half-yearly/yearly: anchor on dueMonth
      const anchor_m = (bill.dueMonth ?? 1) - 1  // 0-based
      const today_d  = new Date(today)
      let y = today_d.getUTCFullYear() - 1, m = anchor_m
      for (let i = 0; i < 20; i++) {
        const ym   = `${y}-${String(m + 1).padStart(2, '0')}`
        const date = clamp_to_month(y, m, bill.dueDay)
        if (date > range_end) break
        if (date >= range_start && date <= range_end) {
          const is_paid = bill.monthlyStatus?.some(s => s.yearMonth === ym && s.paid) ?? false
          if (!is_paid) {
            add_item(date, bill.id, bill.accountId ?? '', `-${bill.amount}`, bill.name, 'fixed')
          }
        }
        m += step
        while (m > 11) { m -= 12; y++ }
      }
    }
  }

  // Insurance premiums (outflow)
  for (const ins of insurances) {
    if (ins.deletedAt) continue
    const step = INS_FREQ_MONTHS[ins.frequency] ?? 12
    let d = new Date(ins.nextDueDate + 'T12:00:00')
    for (let guard = 0; guard < 100 && d.toISOString().slice(0, 10) < range_start; guard++) {
      d = addMonths(d, step)
    }
    for (let i = 0; i < 50; i++) {
      const date = d.toISOString().slice(0, 10)
      if (date > range_end) break
      if (date >= range_start) {
        add_item(date, ins.id, '', `-${ins.premium}`, `${ins.name} premium`, 'fixed')
      }
      d = addMonths(d, step)
    }
  }

  // Subscription renewals (outflow)
  for (const sub of subscriptions) {
    if (sub.deletedAt) continue
    const is_weekly = sub.cycle === 'weekly'
    const step = is_weekly ? 7 : (SUB_CYCLE_MONTHS[sub.cycle] ?? 1)
    let d = new Date(sub.renewalDate + 'T12:00:00')
    for (let guard = 0; guard < 200 && d.toISOString().slice(0, 10) < range_start; guard++) {
      d = is_weekly ? addDays(d, step) : addMonths(d, step)
    }
    for (let i = 0; i < 100; i++) {
      const date = d.toISOString().slice(0, 10)
      if (date > range_end) break
      if (date >= range_start) {
        add_item(date, sub.id, sub.accountId ?? '', `-${sub.amount}`, `${sub.name} renewal`, 'fixed')
      }
      d = is_weekly ? addDays(d, step) : addMonths(d, step)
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
    const today_d = new Date(today)
    let sy = today_d.getUTCFullYear(), sm = today_d.getUTCMonth() + (i + 1)
    while (sm > 11) { sm -= 12; sy++ }
    const ym = `${sy}-${String(sm + 1).padStart(2, '0')}`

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
