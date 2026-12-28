import { db, softDelete, live } from './db'
import { enqueue_outbox } from './outbox'
import type { Account, CreditCard, Loan, FD, RD, Transaction, CardEMI, IncomeSource } from './types'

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

// Computes balances for all non-deleted accounts in a single Dexie pass.
export async function compute_all_balances(): Promise<Record<string, number>> {
  const accounts = await list_accounts()
  const all_txns = await db.transactions.filter(t => t.deletedAt === null).toArray()

  const balances: Record<string, number> = {}
  for (const a of accounts) {
    balances[a.id] = parseFloat(a.openingBalance) || 0
  }

  const account_map = new Map(accounts.map(a => [a.id, a]))

  for (const t of all_txns) {
    const amount = parseFloat(t.amount) || 0
    const src = account_map.get(t.accountId)
    if (src) {
      const is_cc = src.type === 'credit_card'
      if (is_cc) {
        if (t.type === 'expense' || t.type === 'transfer') balances[src.id] += amount
        else if (t.type === 'refund' || t.type === 'cashback') balances[src.id] -= amount
      } else {
        if (t.type === 'income' || t.type === 'refund' || t.type === 'cashback') balances[src.id] += amount
        else if (t.type === 'expense' || t.type === 'transfer') balances[src.id] -= amount
      }
    }
    if (t.toAccountId && t.type === 'transfer') {
      const dst = account_map.get(t.toAccountId)
      if (dst) {
        if (dst.type === 'credit_card') balances[dst.id] -= amount
        else balances[dst.id] += amount
      }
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

// ── Full transaction list (for forecast) ─────────────────────────────────────

export async function list_all_transactions(): Promise<Transaction[]> {
  return db.transactions
    .orderBy('date')
    .reverse()
    .filter(t => t.deletedAt === null)
    .toArray()
}
