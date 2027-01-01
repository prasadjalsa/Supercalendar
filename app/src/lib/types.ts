// ── Base ─────────────────────────────────────────────────────────────────────

export interface BaseRecord {
  id: string
  createdAt: string   // ISO 8601
  updatedAt: string   // ISO 8601
  deletedAt: string | null
  schemaVersion: number
}

// ── Calendar and notes ───────────────────────────────────────────────────────

export type EventType = 'birthday' | 'anniversary' | 'special' | 'other'
export type RepeatType = 'none' | 'yearly' | 'rrule'

export interface CalendarEvent extends BaseRecord {
  title: string
  date: string            // YYYY-MM-DD
  type: EventType
  category: string | null
  repeat: RepeatType
  startYear: number | null
  reminderOffsets: number[] // minutes before event
  giftNotes: string
  notes: string
  rruleString: string | null
}

export interface ChecklistItem {
  id: string
  text: string
  done: boolean
}

export type Mood = 'great' | 'good' | 'okay' | 'bad' | 'awful'

export interface DayNote extends BaseRecord {
  date: string            // YYYY-MM-DD
  text: string
  checklist: ChecklistItem[]
  mood: Mood | null
  tags: string[]
  attachments: string[]   // attachment IDs
}

export interface Task extends BaseRecord {
  title: string
  rruleString: string | null
  time: string | null     // HH:MM
  priority: 'low' | 'medium' | 'high'
  category: string | null
  active: boolean
}

export interface TaskLog extends BaseRecord {
  taskId: string
  date: string
  status: 'done' | 'skipped'
  note: string
}

export interface Category extends BaseRecord {
  name: string
  color: string           // hex
  kind: 'event' | 'finance'
}

export interface Holiday extends BaseRecord {
  date: string
  name: string
  country: string         // ISO 3166-1 alpha-2
}

// ── Financial profile ────────────────────────────────────────────────────────

export type AccountType = 'cash' | 'bank' | 'credit_card'

export interface Account extends BaseRecord {
  name: string
  type: AccountType
  openingBalance: string  // decimal string
  openingDate: string     // YYYY-MM-DD
  // currentBalance is computed, never stored
}

export interface CreditCard extends Account {
  creditLimit: string
  statementDay: number    // 1–28
  dueDay: number          // days after statement close
  minimumDueRule: 'full' | 'minimum' | 'custom'
  minimumDuePercent: string | null
  interestRateMonthly: string
  lateFeeAmount: string
  payingAccountId: string | null
  autoPay: boolean
  rewardPoints: number
  // Statement tracking — updated manually when each bill is received/paid
  lastStatementAmount?: string      // amount billed on the last closed statement
  lastStatementPaid?: string        // amount paid so far on the last statement
  lastStatementCloseDate?: string   // close date of the last entered statement (YYYY-MM-DD)
}

export interface LoanPrepayment {
  date: string
  amount: string
  reduceTenure: boolean
}

export interface LoanRateChange {
  fromDate: string
  newRate: string
}

export interface LoanEmiHoliday {
  fromDate: string
  toDate: string
}

export interface Loan extends BaseRecord {
  name: string
  lender: string
  principal: string
  pendingPrincipal?: string | null   // outstanding balance — manually updated
  interestRate: string    // kept for backward compat; not shown in simplified form
  rateType: 'fixed' | 'floating'
  tenureMonths: number    // 0 = open-ended (no end cap in forecast)
  emiAmount: string
  emiDay: number          // 1–28
  startDate: string
  payingAccountId: string | null
  prepayments: LoanPrepayment[]
  rateChanges: LoanRateChange[]
  emiHolidays: LoanEmiHoliday[]
  lastEmiDateOverride?: string | null
  notifyDaysBefore?: number | null  // null = off, 0 = same day, 1/7/15 = days before
  paidDates?: string[]              // YYYY-MM-DD dates when EMI was logged as paid from calendar
  // remainingBalance and endDate are computed
}

export type FdCompounding = 'monthly' | 'quarterly' | 'half_yearly' | 'annual' | 'cumulative'
export type FdPayoutOption = 'monthly' | 'quarterly' | 'at_maturity'

export interface FD extends BaseRecord {
  name: string
  bank: string
  principal: string
  interestRate: string    // annual %
  compounding: FdCompounding
  payoutOption: FdPayoutOption
  startDate: string
  // Exactly one of the three tenure fields must be non-null.
  // tenureDays for FDs the bank quotes in days (e.g. 390).
  // maturityDate when the bank states the exact end date.
  tenureMonths: number | null
  tenureDays: number | null
  maturityDate: string | null   // YYYY-MM-DD overrides the other two
  tdsRate: string         // e.g. '10' for 10%
  sourceAccountId: string | null
  payoutAccountId: string | null
  autoRenew: boolean
  prematureWithdrawalPenalty: string  // % reduction on rate
  notifyDaysBefore?: number | null  // null = off, 0 = same day, 1/7/15 = days before
  // effective maturity date and amounts are computed via finance.ts
}

export type DebitShiftRule = 'none' | 'prev_working' | 'next_working'

export interface RdInstallment {
  date: string            // scheduled date
  status: 'scheduled' | 'shifted' | 'paid' | 'missed'
  shiftedToDate: string | null
  penaltyApplied: boolean
}

export interface RD extends BaseRecord {
  name: string
  bank: string
  monthlyInstallment: string
  interestRate: string    // annual %
  startDate: string
  tenureMonths: number
  debitDay: number        // 1–28
  debitAccountId: string | null
  debitShiftRule: DebitShiftRule
  installments: RdInstallment[]
  penaltyRate: string     // % per missed installment
  notifyDaysBefore?: number | null  // null = off, 0 = same day, 1/7/15 = days before
  // maturityDate and maturityAmount are computed
}

export type InvestmentType = 'sip' | 'mutual_fund' | 'stock' | 'other'

export interface Investment extends BaseRecord {
  name: string
  type: InvestmentType
  monthlyAmount: string | null  // SIP amount
  sipDay: number | null
  invested: string
  currentValue: string
  accountId: string | null
  notifyDaysBefore?: number | null  // null = off, 0 = same day, 1/7/15 = days before (SIP debit day)
}

export type InsuranceFrequency = 'monthly' | 'quarterly' | 'half_yearly' | 'annual'

export interface Insurance extends BaseRecord {
  name: string
  insType: string         // 'life' | 'health' | 'vehicle' | 'other'
  provider: string
  premium: string
  frequency: InsuranceFrequency
  nextDueDate: string
  coverage: string
  policyDocument: string | null
  accountId?: string | null         // bank account to debit premium from
  notifyDaysBefore?: number | null  // null = off, 0 = same day, 1/7/15 = days before nextDueDate
}

export type CardEmiStatus = 'active' | 'closed' | 'foreclosed'

export interface CardEMI extends BaseRecord {
  cardId: string
  sourceTransactionId: string
  principal: string
  interestRate: string    // monthly %
  rateType: 'flat' | 'reducing'
  processingFee: string
  gst: string
  tenureMonths: number
  startStatementCloseDate: string   // ISO date — cycle anchor
  installmentAmount: string
  status: CardEmiStatus
}

// ── Money tracking ───────────────────────────────────────────────────────────

export type TransactionType =
  | 'income' | 'expense' | 'transfer' | 'refund' | 'cashback' | 'adjustment'

export interface Transaction extends BaseRecord {
  date: string
  amount: string          // always positive
  type: TransactionType
  category: string | null
  tags: string[]
  paymentMethod: string | null
  accountId: string
  toAccountId: string | null  // transfers
  note: string
  attachment: string | null
  recurringId: string | null
  emiId: string | null
  originalTransactionId: string | null  // for refunds
  reimbursable: boolean
  taxTag: string | null   // '80C' | 'interest_income' | etc.
}

export interface RecurringTransaction extends BaseRecord {
  rruleString: string
  amount: string
  type: TransactionType
  category: string | null
  accountId: string
  isVariable: boolean
}

export interface IncomeSource extends BaseRecord {
  name: string
  type: 'fixed' | 'variable'
  expectedAmount: string
  rruleString: string
  // Per-month overrides: when present for a yearMonth, replaces expectedAmount in the forecast.
  monthlyOverrides?: Array<{ yearMonth: string; amount: string }>
  // Per-month log: tracks when income was actually received.
  monthlyStatus?: Array<{ yearMonth: string; actualAmount: string; loggedDate: string }>
}

export interface BillMonthStatus {
  yearMonth: string       // YYYY-MM
  paid: boolean
  paidDate: string | null
}

export type BillCycle = 'monthly' | 'quarterly' | 'half_yearly' | 'yearly' | 'custom' | 'one_time'

export interface Bill extends BaseRecord {
  name: string
  amount: string
  isEstimated: boolean
  dueDay: number | null
  dueMonth?: number | null       // 1–12; required for quarterly/half_yearly/yearly cycles
  cycle?: BillCycle              // defaults to 'monthly' when absent
  customDays?: number | null     // interval in days; used only when cycle === 'custom'
  customStartDate?: string | null  // YYYY-MM-DD anchor for custom cycle
  rruleString: string | null
  accountId: string
  autoDebit: boolean
  monthlyStatus: BillMonthStatus[]
  notifyDaysBefore?: number | null  // null = off, 0 = same day, 1/7/15 = days before due
}

export type SubscriptionCycle = 'weekly' | 'monthly' | 'quarterly' | 'annual'

export interface Subscription extends BaseRecord {
  name: string
  amount: string
  renewalDate: string
  cycle: SubscriptionCycle
  accountId: string | null
  notifyDaysBefore?: number | null  // null = off, 0 = same day, 1/7/15 = days before renewal
}

export interface Budget extends BaseRecord {
  category: string
  monthlyLimit: string
}

export interface Goal extends BaseRecord {
  name: string
  targetAmount: string
  savedAmount: string
  targetDate: string
  accountId: string | null
}

export type SplitDirection = 'lent' | 'borrowed'

export interface SplitEntry extends BaseRecord {
  person: string
  amount: string
  direction: SplitDirection
  settled: boolean
  settledDate: string | null
  relatedTransactionId: string | null
}

export interface ImportRule extends BaseRecord {
  pattern: string
  category: string
  accountId: string | null
}

// ── Settings ─────────────────────────────────────────────────────────────────

export interface AppSettings {
  currency: string
  currencySymbol: string
  weekStart: 0 | 1          // 0=Sunday, 1=Monday
  dateFormat: string
  country: string
  theme: 'system' | 'light' | 'dark'
  timezone: string           // IANA zone, e.g. 'Asia/Kolkata'
  quietHoursEnabled: boolean
  quietHoursStart: string   // HH:MM
  quietHoursEnd: string     // HH:MM
  backupReminderDays: number
  lastBackupAt: string | null
  notificationsEnabled: boolean
  defaultReminderOffsets: number[]  // minutes before event
  reminderHorizonDays: number              // how far ahead to schedule reminder jobs (7/14/30/60)
  reminderTime: string                     // HH:MM — time-of-day for all reminder notifications
}

// ── Notifications / devices ───────────────────────────────────────────────────

// Stored at users/{uid}/devices/{deviceId} in Firestore.
// deviceId is a UUID kept in localStorage (sc_device_id).
export interface DeviceInfo {
  name: string              // e.g. "Chrome on iPhone"
  lastActive: string        // ISO 8601
  revoked: boolean
  fcmToken: string | null
  fcmTokenUpdatedAt: string | null
}

// Stored at users/{uid}/reminderJobs/{jobId} in Firestore.
// fireAt is plaintext so the GitHub Actions cron can query without decrypting.
export interface ReminderJob {
  id: string
  fireAt: string            // plaintext ISO 8601 — intentional (cron query)
  sentAt: string | null
  iv: string                // AES-GCM IV for ciphertext
  ciphertext: string        // encrypted { title: string; body: string; eventId: string }
}

export type ReminderJobAction = 'send' | 'skip_future' | 'skip_sent' | 'skip_expired'

export type OutboxOperation = 'upsert' | 'delete'

export interface OutboxItem {
  id: string
  recordId: string
  tableName: string
  operation: OutboxOperation
  payload: unknown
  createdAt: string
  retryCount: number
  nextRetryAt: string
  dead: boolean
}

// ── Computed (never stored) ───────────────────────────────────────────────────

export type FinancialDateKind =
  | 'rd_debit' | 'loan_emi' | 'card_emi' | 'card_statement' | 'card_due'
  | 'fd_maturity' | 'rd_maturity' | 'bill_due' | 'subscription_renewal'
  | 'insurance_premium' | 'sip' | 'income'

export type FinancialDateStatus = 'expected' | 'confirmed' | 'paid' | 'missed'

export interface FinancialDate {
  date: string
  kind: FinancialDateKind
  sourceId: string
  amount: string
  status: FinancialDateStatus
  accountId: string
  label: string
}

export interface ForecastItem {
  date: string
  source: string
  accountId: string
  amount: string            // positive=inflow, negative=outflow
  confidence: 'fixed' | 'estimated'
  label: string
}

// ── Backup ───────────────────────────────────────────────────────────────────

export interface BackupData {
  events: CalendarEvent[]
  dayNotes: DayNote[]
  tasks: Task[]
  taskLogs: TaskLog[]
  categories: Category[]
  accounts: Account[]
  loans: Loan[]
  fds: FD[]
  rds: RD[]
  investments: Investment[]
  insurances: Insurance[]
  cardEmis: CardEMI[]
  transactions: Transaction[]
  recurringTransactions: RecurringTransaction[]
  incomeSources: IncomeSource[]
  bills: Bill[]
  subscriptions: Subscription[]
  budgets: Budget[]
  goals: Goal[]
  splitEntries: SplitEntry[]
  importRules: ImportRule[]
  settings: AppSettings
}

export interface KeyBundle {
  salt: string                        // hex
  wrapped_data_key: string            // b64
  recovery_wrapped_data_key: string   // b64
  email_local: string
  profile_c?: string                  // AES-GCM ciphertext of { name }
  profile_iv?: string
}

// Stored at recovery/{sha256(recovery_key_bytes)} — readable without auth so
// recovery works from any device without needing localStorage.
export interface RecoveryIndexDoc {
  email_local: string
  rec_auth_c: string    // AES-GCM ciphertext of auth_key, encrypted with rec_ek
  rec_auth_iv: string
  rec_wrapped_dk: string  // AES-KW wrapped data_key, wrapped with rec_wk
}

// Stored at users/{uid}/public/profile — plaintext, readable by all members.
export interface MemberPublicProfile {
  uid: string
  name: string
  joinedAt: string   // ISO 8601
}

// Returned by list_invites() — the code is the Firestore doc ID.
export interface InviteRecord {
  code: string
  createdAt: string
  createdBy: string | null
  expiresAt?: string
  used: boolean
  usedBy: string | null
  usedByName?: string
}

export type BackupFile =
  | { version: number; exportedAt: string; appVersion: string; encrypted: false; data: BackupData }
  | { version: number; exportedAt: string; appVersion: string; encrypted: true; c: string; iv: string }
