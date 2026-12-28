import { db, softDelete, live } from './db'
import { enqueue_outbox } from './outbox'
import type { Account, CreditCard, Loan, FD, RD, Transaction, CardEMI, IncomeSource, Investment, Bill, Insurance, Subscription, YearlyExpense } from './types'

// ── Accounts ──────────────────────────────────────────────────────────────────

export async function save_account(account: Account | CreditCard): Promise<void> {
  await db.accounts.put(account as Account)
  await enqueue_outbox('accounts', account.id, 'upsert', account)
}

export async function delete_account(id: string): Promise<void> {
  await softDelete(db.accounts, id)
  const record = await db.accounts.get(id)
  if (record) await enqueue_outbox('accounts', id, 'delete', record)
}

export async function list_accounts(): Promise<(Account | CreditCard)[]> {
  return live(db.accounts).toArray() as Promise<(Account | CreditCard)[]>
}

// ── Loans ─────────────────────────────────────────────────────────────────────

export async function save_loan(loan: Loan): Promise<void> {
  await db.loans.put(loan)
  await enqueue_outbox('loans', loan.id, 'upsert', loan)
}

export async function delete_loan(id: string): Promise<void> {
  await softDelete(db.loans, id)
  const record = await db.loans.get(id)
  if (record) await enqueue_outbox('loans', id, 'delete', record)
}

export async function list_loans(): Promise<Loan[]> {
  return live(db.loans).toArray()
}

// ── FDs ───────────────────────────────────────────────────────────────────────

export async function save_fd(fd: FD): Promise<void> {
  await db.fds.put(fd)
  await enqueue_outbox('fds', fd.id, 'upsert', fd)
}

export async function delete_fd(id: string): Promise<void> {
  await softDelete(db.fds, id)
  const record = await db.fds.get(id)
  if (record) await enqueue_outbox('fds', id, 'delete', record)
}

export async function list_fds(): Promise<FD[]> {
  return live(db.fds).toArray()
}

// ── RDs ───────────────────────────────────────────────────────────────────────

export async function save_rd(rd: RD): Promise<void> {
  await db.rds.put(rd)
  await enqueue_outbox('rds', rd.id, 'upsert', rd)
}

export async function delete_rd(id: string): Promise<void> {
  await softDelete(db.rds, id)
  const record = await db.rds.get(id)
  if (record) await enqueue_outbox('rds', id, 'delete', record)
}

export async function list_rds(): Promise<RD[]> {
  return live(db.rds).toArray()
}

// ── Transactions ──────────────────────────────────────────────────────────────

export async function save_transaction(tx: Transaction): Promise<void> {
  await db.transactions.put(tx)
  await enqueue_outbox('transactions', tx.id, 'upsert', tx)
}

export async function delete_transaction(id: string): Promise<void> {
  await softDelete(db.transactions, id)
  const record = await db.transactions.get(id)
  if (record) await enqueue_outbox('transactions', id, 'delete', record)
}

export async function list_recent_transactions(limit = 50): Promise<Transaction[]> {
  return db.transactions
    .orderBy('date')
    .reverse()
    .filter(t => t.deletedAt === null)
    .limit(limit)
    .toArray()
}

// ── Balance computation ───────────────────────────────────────────────────────

// Computes the current balance for a single account.
// Credit cards: opening + expenses (owed) − payments and refunds.
// Bank/cash: opening + income/refunds − expenses/transfers.
export async function compute_balance(account_id: string): Promise<number> {
  const account = (await db.accounts.get(account_id)) as (Account | CreditCard) | undefined
  if (!account || account.deletedAt !== null) return 0

  const is_cc = account.type === 'credit_card'
  let balance = parseFloat(account.openingBalance) || 0

  const all_txns = await db.transactions.filter(t => t.deletedAt === null).toArray()

  for (const t of all_txns) {
    const amount = parseFloat(t.amount) || 0
    if (t.accountId === account_id) {
      if (is_cc) {
        if (t.type === 'expense' || t.type === 'transfer') balance += amount
        else if (t.type === 'refund' || t.type === 'cashback') balance -= amount
      } else {
        if (t.type === 'income' || t.type === 'refund' || t.type === 'cashback') balance += amount
        else if (t.type === 'expense' || t.type === 'transfer') balance -= amount
      }
    } else if (t.toAccountId === account_id && t.type === 'transfer') {
      // Transfer arriving at this account
      if (is_cc) balance -= amount   // payment to card reduces outstanding
      else balance += amount          // money received
    }
  }

  return balance
}

// Computes balances for all non-deleted accounts.
// CC accounts: use openingBalance directly (managed via MoneyPage statement entry).
// Bank/savings/cash accounts: openingBalance acts as the starting seed; transactions
// are applied on top so the balance stays current as the user logs entries.
export async function compute_all_balances(): Promise<Record<string, number>> {
  const accounts = await list_accounts()
  const balances: Record<string, number> = {}
  const cc_ids = new Set<string>()

  for (const a of accounts) {
    if (a.deletedAt !== null) continue
    balances[a.id] = parseFloat(a.openingBalance) || 0
    if (a.type === 'credit_card') cc_ids.add(a.id)
  }

  // Apply transactions only to non-CC accounts to avoid conflicting with
  // the MoneyPage statement-based balance management for CC cards.
  const all_txns = await db.transactions.filter(t => t.deletedAt === null).toArray()
  for (const t of all_txns) {
    const amount = parseFloat(t.amount) || 0

    if (!cc_ids.has(t.accountId) && t.accountId in balances) {
      if (t.type === 'income' || t.type === 'refund' || t.type === 'cashback') {
        balances[t.accountId] += amount
      } else if (t.type === 'expense' || t.type === 'transfer') {
        balances[t.accountId] -= amount
      }
    }

    if (t.toAccountId && !cc_ids.has(t.toAccountId) && t.toAccountId in balances) {
      balances[t.toAccountId] += amount
    }
  }

  return balances
}

// ── CardEMI ───────────────────────────────────────────────────────────────────

export async function save_card_emi(emi: CardEMI): Promise<void> {
  await db.cardEmis.put(emi)
  await enqueue_outbox('cardEmis', emi.id, 'upsert', emi)
}

export async function delete_card_emi(id: string): Promise<void> {
  await softDelete(db.cardEmis, id)
  const record = await db.cardEmis.get(id)
  if (record) await enqueue_outbox('cardEmis', id, 'delete', record)
}

export async function list_card_emis(): Promise<CardEMI[]> {
  return live(db.cardEmis).toArray()
}

export async function list_card_emis_for_card(card_id: string): Promise<CardEMI[]> {
  return db.cardEmis
    .filter(e => e.cardId === card_id && e.deletedAt === null)
    .toArray()
}

// ── IncomeSources ─────────────────────────────────────────────────────────────

export async function save_income_source(src: IncomeSource): Promise<void> {
  await db.incomeSources.put(src)
  await enqueue_outbox('incomeSources', src.id, 'upsert', src)
}

export async function delete_income_source(id: string): Promise<void> {
  await softDelete(db.incomeSources, id)
  const record = await db.incomeSources.get(id)
  if (record) await enqueue_outbox('incomeSources', id, 'delete', record)
}

export async function list_income_sources(): Promise<IncomeSource[]> {
  return live(db.incomeSources).toArray()
}

// ── Investments ───────────────────────────────────────────────────────────────

export async function save_investment(inv: Investment): Promise<void> {
  await db.investments.put(inv)
  await enqueue_outbox('investments', inv.id, 'upsert', inv)
}

export async function delete_investment(id: string): Promise<void> {
  await softDelete(db.investments, id)
  const record = await db.investments.get(id)
  if (record) await enqueue_outbox('investments', id, 'delete', record)
}

export async function list_investments(): Promise<Investment[]> {
  return live(db.investments).toArray()
}

// ── Bills ─────────────────────────────────────────────────────────────────────

export async function save_bill(bill: Bill): Promise<void> {
  await db.bills.put(bill)
  await enqueue_outbox('bills', bill.id, 'upsert', bill)
}

export async function delete_bill(id: string): Promise<void> {
  await softDelete(db.bills, id)
  const record = await db.bills.get(id)
  if (record) await enqueue_outbox('bills', id, 'delete', record)
}

export async function list_bills(): Promise<Bill[]> {
  return live(db.bills).toArray()
}

export async function list_all_transactions(): Promise<Transaction[]> {
  return db.transactions
    .orderBy('date')
    .reverse()
    .filter(t => t.deletedAt === null)
    .toArray()
}

// ── Insurance ─────────────────────────────────────────────────────────────────

export async function save_insurance(item: Insurance): Promise<void> {
  await db.insurances.put(item)
  await enqueue_outbox('insurances', item.id, 'upsert', item)
}

export async function delete_insurance(id: string): Promise<void> {
  await softDelete(db.insurances, id)
  const record = await db.insurances.get(id)
  if (record) await enqueue_outbox('insurances', id, 'delete', record)
}

export async function list_insurances(): Promise<Insurance[]> {
  return live(db.insurances).toArray()
}

// ── Subscriptions ─────────────────────────────────────────────────────────────

export async function save_subscription(item: Subscription): Promise<void> {
  await db.subscriptions.put(item)
  await enqueue_outbox('subscriptions', item.id, 'upsert', item)
}

export async function delete_subscription(id: string): Promise<void> {
  await softDelete(db.subscriptions, id)
  const record = await db.subscriptions.get(id)
  if (record) await enqueue_outbox('subscriptions', id, 'delete', record)
}

export async function list_subscriptions(): Promise<Subscription[]> {
  return live(db.subscriptions).toArray()
}

// ── Yearly Expenses ───────────────────────────────────────────────────────────

export async function save_yearly_expense(item: YearlyExpense): Promise<void> {
  await db.yearlyExpenses.put(item)
  await enqueue_outbox('yearlyExpenses', item.id, 'upsert', item)
}

export async function delete_yearly_expense(id: string): Promise<void> {
  await softDelete(db.yearlyExpenses, id)
  const record = await db.yearlyExpenses.get(id)
  if (record) await enqueue_outbox('yearlyExpenses', id, 'delete', record)
}

export async function list_yearly_expenses(): Promise<YearlyExpense[]> {
  return live(db.yearlyExpenses).toArray()
}
