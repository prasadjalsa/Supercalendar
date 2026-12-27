import Dexie, { type Table } from 'dexie'
import type {
  CalendarEvent, DayNote, Task, TaskLog, Category, Holiday,
  Account, Loan, FD, RD, Investment, Insurance, CardEMI,
  Transaction, RecurringTransaction, IncomeSource, Bill, Subscription,
  YearlyExpense, Budget, Goal, SplitEntry, ImportRule, OutboxItem,
} from './types'

interface SettingsRow {
  key: string
  value: unknown
}

interface KeystoreRow {
  uid: string
  data_key: CryptoKey
}

export class AppDB extends Dexie {
  events!: Table<CalendarEvent>
  dayNotes!: Table<DayNote>
  tasks!: Table<Task>
  taskLogs!: Table<TaskLog>
  categories!: Table<Category>
  holidays!: Table<Holiday>
  accounts!: Table<Account>
  loans!: Table<Loan>
  fds!: Table<FD>
  rds!: Table<RD>
  investments!: Table<Investment>
  insurances!: Table<Insurance>
  cardEmis!: Table<CardEMI>
  transactions!: Table<Transaction>
  recurringTransactions!: Table<RecurringTransaction>
  incomeSources!: Table<IncomeSource>
  bills!: Table<Bill>
  subscriptions!: Table<Subscription>
  yearlyExpenses!: Table<YearlyExpense>
  budgets!: Table<Budget>
  goals!: Table<Goal>
  splitEntries!: Table<SplitEntry>
  importRules!: Table<ImportRule>
  outbox!: Table<OutboxItem>
  settings!: Table<SettingsRow>
  keystore!: Table<KeystoreRow>

  constructor(name = 'supercalendar') {
    super(name)
    this.version(1).stores({
      events:                'id, date, type, deletedAt, updatedAt',
      dayNotes:              'id, date, deletedAt, updatedAt',
      tasks:                 'id, deletedAt, updatedAt',
      taskLogs:              'id, taskId, date, deletedAt',
      categories:            'id, kind, deletedAt',
      holidays:              'id, date, country',
      accounts:              'id, type, deletedAt, updatedAt',
      loans:                 'id, deletedAt, updatedAt',
      fds:                   'id, deletedAt, updatedAt',
      rds:                   'id, deletedAt, updatedAt',
      investments:           'id, type, deletedAt, updatedAt',
      insurances:            'id, deletedAt, updatedAt',
      cardEmis:              'id, cardId, deletedAt, updatedAt',
      transactions:          'id, date, accountId, type, deletedAt, updatedAt',
      recurringTransactions: 'id, deletedAt, updatedAt',
      incomeSources:         'id, deletedAt, updatedAt',
      bills:                 'id, deletedAt, updatedAt',
      subscriptions:         'id, deletedAt, updatedAt',
      yearlyExpenses:        'id, deletedAt, updatedAt',
      budgets:               'id, category, deletedAt, updatedAt',
      goals:                 'id, deletedAt, updatedAt',
      splitEntries:          'id, deletedAt, updatedAt',
      importRules:           'id, deletedAt, updatedAt',
      outbox:                'id, createdAt, dead, nextRetryAt',
      settings:              'key',
    })
    this.version(2).stores({
      keystore: 'uid',
    })
  }
}

export const db = new AppDB()

// ── Soft-delete helpers ───────────────────────────────────────────────────────

export function newRecord<T extends { id?: string; createdAt?: string; updatedAt?: string; deletedAt?: string | null; schemaVersion?: number }>(
  fields: Omit<T, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'schemaVersion'>
): T {
  const now = new Date().toISOString()
  return {
    id: crypto.randomUUID(),
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
    schemaVersion: 1,
    ...fields,
  } as unknown as T
}

export async function softDelete<T extends { deletedAt: string | null; updatedAt: string }>(
  table: Table<T>,
  id: string,
): Promise<void> {
  await table.update(id, {
    deletedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  } as Partial<T>)
}

export async function restore<T extends { deletedAt: string | null; updatedAt: string }>(
  table: Table<T>,
  id: string,
): Promise<void> {
  await table.update(id, {
    deletedAt: null,
    updatedAt: new Date().toISOString(),
  } as Partial<T>)
}

export async function hardDelete<T>(table: Table<T>, id: string): Promise<void> {
  await table.delete(id)
}

// Live (not deleted) query helper
export function live<T extends { deletedAt: string | null }>(table: Table<T>) {
  return table.filter(r => r.deletedAt === null)
}
