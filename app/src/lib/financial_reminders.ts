import { addMonths, addDays, addWeeks, addQuarters, addYears } from 'date-fns'
import { fd_maturity_date, rd_maturity_date } from './finance'
import type { Loan, FD, RD, Investment, Insurance, Bill, Subscription } from './types'
import type { UpcomingReminder } from './calendar'

interface FinancialData {
  loans:         Loan[]
  fds:           FD[]
  rds:           RD[]
  investments:   Investment[]
  insurances:    Insurance[]
  bills:         Bill[]
  subscriptions: Subscription[]
}

function fire_at(due_date: string, days_before: number, hhmm: string): Date {
  const d = new Date(due_date + `T${hhmm}:00`)
  return addDays(d, -days_before)
}

function in_window(date: Date, now: Date, horizon: Date): boolean {
  return date > now && date <= horizon
}

// Returns the next occurrence of a day-of-month on or after `from`.
function next_day_of_month(day: number, from: Date): Date {
  const d = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth(), Math.min(day, 28)))
  if (d <= from) {
    d.setUTCMonth(d.getUTCMonth() + 1)
  }
  return d
}

export function build_financial_reminders(
  data: FinancialData,
  now: Date,
  horizon_days: number,
  reminder_time = '09:00',
): UpcomingReminder[] {
  const horizon = addDays(now, horizon_days)
  const result: UpcomingReminder[] = []

  // ── Loans — upcoming EMI dates ───────────────────────────────────────────
  for (const loan of data.loans) {
    if (loan.deletedAt || loan.notifyDaysBefore === null) continue
    const elapsed = Math.max(0, Math.floor(
      (now.getTime() - new Date(loan.startDate).getTime()) / (30.44 * 86_400_000)
    ))
    if (loan.tenureMonths > 0 && elapsed >= loan.tenureMonths) continue

    const next_due = next_day_of_month(loan.emiDay, now)
    const fire = fire_at(next_due.toISOString().slice(0, 10), loan.notifyDaysBefore, reminder_time)
    if (in_window(fire, now, horizon)) {
      result.push({
        event_id: `loan_${loan.id}`,
        title:    `EMI due — ${loan.name}`,
        body:     `₹${parseFloat(loan.emiAmount).toLocaleString('en-IN')} EMI due on ${next_due.toISOString().slice(0, 10)}`,
        fire_at:  fire,
      })
    }
  }

  // ── FDs — maturity date ───────────────────────────────────────────────────
  for (const fd of data.fds) {
    if (fd.deletedAt || fd.notifyDaysBefore === null) continue
    const maturity = fd_maturity_date(fd)
    const fire = fire_at(maturity, fd.notifyDaysBefore, reminder_time)
    if (in_window(fire, now, horizon)) {
      result.push({
        event_id: `fd_${fd.id}`,
        title:    `FD maturing — ${fd.name}`,
        body:     `Your FD at ${fd.bank} matures on ${maturity}`,
        fire_at:  fire,
      })
    }
  }

  // ── RDs — next scheduled debit ────────────────────────────────────────────
  for (const rd of data.rds) {
    if (rd.deletedAt || rd.notifyDaysBefore === null) continue
    const next_inst = rd.installments.find(
      i => (i.status === 'scheduled' || i.status === 'shifted') &&
           new Date(i.date) > now
    )
    if (!next_inst) continue
    const fire = fire_at(next_inst.date, rd.notifyDaysBefore, reminder_time)
    if (in_window(fire, now, horizon)) {
      result.push({
        event_id: `rd_${rd.id}`,
        title:    `RD installment — ${rd.name}`,
        body:     `₹${parseFloat(rd.monthlyInstallment).toLocaleString('en-IN')} debit due on ${next_inst.date}`,
        fire_at:  fire,
      })
    }
  }

  // ── RD maturity ───────────────────────────────────────────────────────────
  for (const rd of data.rds) {
    if (rd.deletedAt || rd.notifyDaysBefore === null) continue
    const maturity = rd_maturity_date(rd)
    const fire = fire_at(maturity, rd.notifyDaysBefore, reminder_time)
    if (in_window(fire, now, horizon)) {
      result.push({
        event_id: `rd_mat_${rd.id}`,
        title:    `RD maturing — ${rd.name}`,
        body:     `Your RD at ${rd.bank} matures on ${maturity}`,
        fire_at:  fire,
      })
    }
  }

  // ── Investments (SIP) — next debit day ───────────────────────────────────
  for (const inv of data.investments) {
    if (inv.deletedAt || inv.notifyDaysBefore === null) continue
    if (inv.type !== 'sip' || !inv.sipDay) continue
    const next_due = next_day_of_month(inv.sipDay, now)
    const fire = fire_at(next_due.toISOString().slice(0, 10), inv.notifyDaysBefore, reminder_time)
    if (in_window(fire, now, horizon)) {
      result.push({
        event_id: `sip_${inv.id}`,
        title:    `SIP debit — ${inv.name}`,
        body:     `₹${parseFloat(inv.monthlyAmount!).toLocaleString('en-IN')} SIP on ${next_due.toISOString().slice(0, 10)}`,
        fire_at:  fire,
      })
    }
  }

  // ── Insurance — next due date ─────────────────────────────────────────────
  for (const ins of data.insurances) {
    if (ins.deletedAt || ins.notifyDaysBefore === null) continue
    const fire = fire_at(ins.nextDueDate, ins.notifyDaysBefore, reminder_time)
    if (in_window(fire, now, horizon)) {
      result.push({
        event_id: `ins_${ins.id}`,
        title:    `Insurance renewal — ${ins.name}`,
        body:     `Premium of ₹${parseFloat(ins.premium).toLocaleString('en-IN')} due on ${ins.nextDueDate}`,
        fire_at:  fire,
      })
    }
  }

  // ── Bills — next due date based on cycle ─────────────────────────────────
  for (const bill of data.bills) {
    if (bill.deletedAt || bill.notifyDaysBefore === null) continue
    if (!bill.dueDay) continue

    const next_due = next_day_of_month(bill.dueDay, now)
    const cycle = bill.cycle ?? 'monthly'
    // For non-monthly bills, check if this month is a due month
    if (cycle !== 'monthly') {
      const due_ym = next_due.toISOString().slice(0, 7)
      const due_m = parseInt(due_ym.slice(5, 7))
      if (bill.dueMonth) {
        const CYCLE_MONTHS: Record<string, number> = { quarterly: 3, half_yearly: 6, yearly: 12 }
        const step = CYCLE_MONTHS[cycle] ?? 1
        const offset = ((due_m - bill.dueMonth) % step + step) % step
        if (offset !== 0) continue  // not a due month
      }
    }

    const fire = fire_at(next_due.toISOString().slice(0, 10), bill.notifyDaysBefore, reminder_time)
    if (in_window(fire, now, horizon)) {
      result.push({
        event_id: `bill_${bill.id}`,
        title:    `Bill due — ${bill.name}`,
        body:     `₹${parseFloat(bill.amount).toLocaleString('en-IN')} bill due on ${next_due.toISOString().slice(0, 10)}`,
        fire_at:  fire,
      })
    }
  }

  // ── Subscriptions — next renewal ─────────────────────────────────────────
  for (const sub of data.subscriptions) {
    if (sub.deletedAt || sub.notifyDaysBefore === null) continue
    let renewal = new Date(sub.renewalDate + 'T00:00:00')

    // Advance renewal to the next upcoming date
    while (renewal <= now) {
      if (sub.cycle === 'weekly')      renewal = addWeeks(renewal, 1)
      else if (sub.cycle === 'monthly')   renewal = addMonths(renewal, 1)
      else if (sub.cycle === 'quarterly') renewal = addQuarters(renewal, 1)
      else                                renewal = addYears(renewal, 1)
    }

    const fire = fire_at(renewal.toISOString().slice(0, 10), sub.notifyDaysBefore, reminder_time)
    if (in_window(fire, now, horizon)) {
      result.push({
        event_id: `sub_${sub.id}`,
        title:    `Subscription renewal — ${sub.name}`,
        body:     `₹${parseFloat(sub.amount).toLocaleString('en-IN')} renewal on ${renewal.toISOString().slice(0, 10)}`,
        fire_at:  fire,
      })
    }
  }

  return result
}
