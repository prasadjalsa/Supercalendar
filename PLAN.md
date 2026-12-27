# Super Calendar — Revised Build Plan

## Goal

A personal, local-first app combining a calendar, daily notes, reminders, recurring tasks,
expense tracking, a financial profile (accounts, cards, loans, FD, RD, investments,
insurance), reports, and a forecast of the balance needed in future months. Data syncs
across all devices through the cloud, end-to-end encrypted with an automatically
generated key so the server can never read it. I only remember my username and
password and never type or remember a key. Login required. Delivered as an installable
mobile-first PWA that remembers my login.

---

## Build order

Build in this exact order. Each phase must have passing tests and a commit before
moving on. Do not skip phases.

| Rank | Phase | Why it comes here |
|------|-------|-------------------|
| 1 | Phase 0: Foundation, platform, backup | Everything depends on reliable storage |
| 2 | Phase 1A: CI/CD pipeline and Firebase project wiring | Deploy pipeline must exist before crypto or sync |
| 3 | Phase 1B: Authentication, encryption, key bundle | Sync and all data depends on this |
| 4 | Phase 1C: Sync engine, Firestore rules, devices | All features depend on sync |
| 5 | Phase 1D: FCM, push notifications, reminder jobs | Notifications complete the platform |
| 6 | Phase 2: Calendar, notes, reminders | Core daily use; proves notifications work |
| 7 | Phase 3: Profile and finance setup (with setup wizard) | Forecast needs accurate starting data |
| 8 | Phase 4: Transactions, balances, reconciliation | Balances must be right before projecting |
| 9 | Phase 5: Credit card engine | Cards and EMIs are the hardest forecast input |
| 10 | Phase 6: Forecast | Main goal; needs phases 3–5 |
| 11 | Phase 7: Reports and graphs | Needs transaction history |
| 12 | Phase 8: Recurring tasks | Independent; easy once calendar exists |
| 13 | Phase 9: Bills, insurance, investments, net worth | Extends forecast accuracy |
| 14 | Phase 10: Time-savers | Import, OCR, widgets, extra views |
| 15 | Phase 11: Security, polish, later items | Lock, themes, multi-currency |

---

## Tech stack

### App (PWA)

- React + TypeScript + Vite — installable PWA (manifest, Workbox service worker, offline cache), mobile-first
- Local storage: IndexedDB via Dexie (local-first; app works fully offline)
- Encryption: browser WebCrypto (AES-256-GCM) + Argon2id key derivation via hashwasm
- Charts: Recharts
- Dates and recurrence: date-fns + rrule
- Money math: decimal.js (amounts stored and displayed as normal decimals like 249.50)
- Styling: Tailwind CSS
- Compression before encryption: fflate
- OCR (Phase 10): tesseract.js
- Tests: Vitest for unit/integration; Playwright for e2e (two-device sync)

### Backend (free services only)

- Hosting: Firebase Hosting
- Database: Cloud Firestore (stores encrypted data only; never plaintext)
- Auth: Firebase Authentication, Email/Password provider (password field holds a derived auth key, not the real password — see Phase 1B)
- Push: Firebase Cloud Messaging (FCM)
- Scheduled reminders: GitHub Actions cron workflow running a Node.js script with firebase-admin. GitHub Actions is used because Firebase Spark plan has no free scheduler. FCM delivers the actual notification.
- **Not used**: Cloud Functions, Cloud Storage, Blaze plan, App Check, Google Drive, Google Calendar, any email service, any other third-party service

### Tooling

- Firebase CLI + Firebase Emulator Suite (Auth, Firestore, Hosting) for local dev and tests
- GitHub Actions for CI/CD and reminder cron
- Libraries: `firebase` (modular v9+ SDK), `vite-plugin-pwa`, `@firebase/rules-unit-testing`, `firebase-admin` (reminder script only)

### Firebase Spark plan limits (design for these)

- Firestore: 1 GiB stored, 50 K reads/day, 20 K writes/day
- Hosting: 10 GB storage, ~360 MB/day transfer

Mitigations built in: batch many records into one encrypted document, never one document per record, listen only to one tiny `head` document, compress before encrypting, compact old batches into snapshots, usage page in app shows real-time estimates.

---

## Working rules

1. Build phases in order, in one continuous run. Do not stop for review between phases. Stop only if a decision is truly blocking and cannot be reasonably assumed; state the assumption in README and continue.
2. After each phase: run all tests, fix failures, commit with a clear message, update README with what works.
3. All business logic (recurrence, finance math, forecast, crypto) lives in `/src/lib`, separate from UI, with unit tests.
4. Money is entered, stored and shown as normal decimals. Calculate with decimal.js and round to 2 decimal places only at the final display step.
5. Every record has `id`, `createdAt`, `updatedAt`, `schemaVersion`. Deleting moves to a recycle bin (soft delete via `deletedAt` tombstone).
6. Financial dates (RD debits, EMIs, maturities, card statement/due dates, bills, premiums) are COMPUTED from profile data, never entered again as separate events.
7. Editing or deleting any old transaction must recalculate balances, card statements and the forecast.
8. Handle date edge cases everywhere: day 29/30/31 in short months, leap years, weekends and holidays shifting debits (configurable per item).
9. Seed realistic demo data behind a "Load demo data" button so every screen can be seen working.
10. **Zero-knowledge rule**: encryption and decryption happen only on the device. No plaintext user data, no password and no encryption key is ever sent to, stored on, or logged by the server. Add a test that fails if a plaintext field reaches the Firestore emulator.
11. Derived data (balances, forecast, financial dates) is never synced; each device recomputes it.
12. **Free-tier rule**: the whole app must run on Firebase Spark plus GitHub, with no other service. Add a usage page that estimates reads, writes and storage against the free limits. Show a warning when storage reaches 80% of 1 GiB.
13. Ask before adding any dependency not listed above.
14. Every record carries a `schemaVersion` integer. When a new phase adds fields, write a migration function that upgrades records read from storage before use. Never break old encrypted batches.
15. `OutboxItem` retries use exponential backoff starting at 5 s, capped at 5 minutes, with a hard limit of 10 retries before the item is moved to a dead-letter log and the user is notified.

---

## Data model

### Shared base (every stored record)

```
id: string (uuid)
createdAt: string (ISO 8601)
updatedAt: string (ISO 8601)
deletedAt: string | null
schemaVersion: number
```

### Calendar and notes

- **Event**: title, date, type (`birthday | anniversary | special | other`), category, repeat (`none | yearly | rrule`), startYear, reminderOffsets[], giftNotes, notes
- **DayNote**: date, text, checklist items, mood, tags[], attachments
- **Task**: title, repeat rule, time, priority, category, active
- **TaskLog**: taskId, date, status (`done | skipped`), note
- **Category**: name, color, kind (`event | finance`)
- **Holiday**: date, name, country

### Financial profile

- **Account**: name, type (`cash | bank | credit_card`), openingBalance, openingDate
  - `currentBalance` is computed, never stored
- **CreditCard** (extends Account): creditLimit, statementDay, dueDay, minimumDueRule, interestRateMonthly, lateFeeRule, payingAccountId, autoPay, rewardPoints
- **Loan**: name, lender, principal, interestRate, rateType (`fixed | floating`), tenureMonths, emiAmount, emiDay, startDate, payingAccountId, prepayments[], rateChanges[], emiHolidays[], remainingBalance (computed), endDate (computed)
- **FD**: name, bank, principal, interestRate (annual %), compounding (`monthly | quarterly | half_yearly | annual | cumulative`), payoutOption (`monthly | quarterly | at_maturity`), startDate, **tenure — exactly one of** {tenureMonths, tenureDays, maturityDate} must be set (supports banks that quote in days or give a fixed end date), tdsRate, sourceAccountId, payoutAccountId, autoRenew, prematureWithdrawalPenalty (% rate reduction)
  - maturityDate and net maturity amount are computed by `finance.ts`; never stored
- **RD**: name, bank, monthlyInstallment, interestRate (annual %), startDate, tenureMonths, debitDay, debitAccountId, debitShiftRule (`none | prev_working | next_working`), installments[] (each has: date, status `scheduled | shifted | paid | missed`, shiftedToDate?, penaltyApplied), penaltyRate (% per missed installment), maturityDate (computed), maturityAmount (computed)
  - **Fix**: each installment carries an explicit status so penalty logic knows whether a debit was missed vs. legitimately shifted, and can charge the penalty only on genuine misses.
- **Investment**: name, type (`sip | mutual_fund | stock | other`), monthlyAmount, sipDay, invested, currentValue, accountId
- **Insurance**: name, type, provider, premium, frequency, nextDueDate, coverage, policyDocument
- **CardEMI**: cardId, sourceTransactionId, principal, interestRate (monthly %), **rateType (`flat | reducing`)**, processingFee, gst, tenureMonths, startStatementCloseDate (ISO date — the close date of the first statement that includes installment 1), installmentAmount, status (`active | closed | foreclosed`)
  - **Fix**: `startStatementCloseDate` replaces the ambiguous `startStatement` identifier. All cycle calculations use this as the anchor date, ensuring consistent results across devices.
  - `rateType = 'flat'`: interest = P × r_monthly × n, same every month (most Indian banks)
  - `rateType = 'reducing'`: EMI formula applied with the monthly rate (reducing balance)

### Money tracking

- **Transaction**: date, amount, type (`income | expense | transfer | refund | cashback | adjustment`), category, tags[], paymentMethod, accountId, note, attachment, recurringId, emiId, originalTransactionId (for refunds), reimbursable, taxTag
- **RecurringTransaction**: rrule, amount, type, category, accountId, isVariable
- **IncomeSource**: name, type (`fixed | variable`), expectedAmount, rrule
  - `safeEstimateAmount` is **removed from the model** — it is computed at forecast time as the minimum of the last 6 months' actual income for that source
- **Bill**: name, amount (fixed or estimated), dueDay or rrule, accountId, autoDebit, paid status per month
- **Subscription**: name, amount, renewalDate, cycle
- **YearlyExpense**: name, amount, dueDate, setAsideMonthly (sinking fund)
- **Budget**: category, monthlyLimit
- **Goal**: name, targetAmount, savedAmount, targetDate
- **SplitEntry / Loan given-taken**: person, amount, direction, settled
- **ImportRule**: pattern (merchant text), category, account

### Cloud and security (all under `users/{uid}` in Firestore)

- **Auth user** (Firebase Authentication): uid, synthetic email built from username (`username@supercal.invalid`), password field = client-derived auth key (never the real password)
- **KeyBundle**: kdfParams (see below), version, dataKeyWrappedByPassword, dataKeyWrappedByRecoveryKey
- **Batch**: id, createdAt (server timestamp), deviceId, iv, ciphertext (many encrypted records in one document, kept under ~700 KB after compression)
- **Snapshot**: id, createdAt, coversUpTo, part, iv, ciphertext
- **Head**: latestBatchAt, latestSnapshotId (tiny document that all devices listen to)
- **Device**: id, name, lastActive, revoked, fcmToken, fcmTokenUpdatedAt
- **ReminderJob**: fireAt (plaintext ISO time — intentional, so the GitHub Actions script can query it without decrypting), iv, ciphertext, sentAt
- **BlobChunk**: id, part, iv, ciphertext
- **OutboxItem** (client only, IndexedDB): recordId, operation, createdAt, retryCount, nextRetryAt, dead (boolean)
- **config/access** (global, not under uid): uids[], locked

### Computed (never stored or synced)

- **FinancialDate**: date, kind (`rd_debit | loan_emi | card_emi | card_statement | card_due | fd_maturity | rd_maturity | bill_due | subscription_renewal | insurance_premium | sip | yearly_expense`), sourceId, amount, status (`expected | confirmed | paid | missed`)
- **ForecastItem**: date, source, accountId, amount, confidence (`fixed | estimated`)
- **AccountBalance**: accountId, balance — recomputed from opening balance + all non-deleted transactions sorted by date

---

## Argon2id parameters (pinned)

```
algorithm: Argon2id
memoryCost: 65536 (64 MB)
timeCost: 3 (iterations)
parallelism: 1
outputLen: 64 bytes
```

The 64-byte output is split with HKDF-SHA-256:
- First 32 bytes → `auth_key` (used as the Firebase Authentication password)
- Second 32 bytes → `wrapping_key` (used to wrap the data key; never leaves the device)

Salt is derived as `HKDF(username_bytes, "supercal-v1-salt", 16 bytes)` — deterministic so the user can derive it on any device from username alone, with no server round-trip. This is weaker than a random salt stored server-side, but it is an intentional, documented tradeoff for offline derivation. The `kdfParams.version` field allows upgrading the salt scheme later.

---

## Phases

### Phase 0: Foundation, platform and backup

- Monorepo layout: `/app` (PWA), `/firebase` (rules, indexes, emulator config), `/reminders` (cron script), `/.github/workflows`
- Vite + React + TypeScript scaffold; Tailwind; bottom navigation (Calendar, Tasks, Money, Reports, Profile)
- PWA manifest and service worker (via vite-plugin-pwa + Workbox; custom SW for FCM added in Phase 1D)
- Dexie database layer: schema versioned from day one, soft delete with `deletedAt` tombstone, recycle bin screen
- Notification permission request flow; in-app reminder check on app open (push delivery added in Phase 1D)
- **Backup and restore from day one**: export full data as an encrypted file; periodic backup reminder in-app. Phase 1B makes this file decryptable with the Recovery Key.
- Settings: currency, week start, date format, country (for holidays), quiet hours
- Demo data loader behind a "Load demo data" button — covers every data type so every screen can be verified
- Vitest setup; first unit test: soft delete round-trip and recycle bin restore

---

### Phase 1A: CI/CD pipeline and Firebase project wiring

**What this phase delivers**: a deployed (empty) app reachable at `https://<project>.web.app`, with automated deploy on push to `main`.

- Repo layout finalised; `.env.example` documented; real `.env` gitignored
- `deploy.yml`: on push to `main` — install, test, build, deploy to Firebase Hosting, deploy Firestore rules and indexes. Uses GitHub Secret `FIREBASE_DEPLOY_KEY`.
- `reminders.yml`: scheduled cron (every 5 min on public repo, every 30 min on private). Uses GitHub Secret `FIREBASE_REMINDER_KEY`. Added in Phase 1D once the reminder script exists.
- Pull requests run tests only
- README: step-by-step deployment guide — create Firebase project (Spark plan), enable Hosting + Authentication (Email/Password) + Firestore, add web app, fill `.env`, create two service accounts with minimal roles, add GitHub Secrets, push to `main`, install PWA from `web.app` URL
- Firebase web config values (apiKey, projectId, etc.) are public identifiers, not secrets; documented in README
- Firestore indexes file (`firestore.indexes.json`) includes from day one:
  - `users/{uid}/batches`: composite index on `createdAt ASC` (for ordered sync pull)
  - `users/{uid}/reminderJobs`: composite index on `fireAt ASC, sentAt ASC` (for the reminder script query)

---

### Phase 1B: Authentication, encryption and key bundle

**What this phase delivers**: sign-up, login, and an encrypted key bundle in Firestore. All data written from here on is encrypted.

**Private-use allow-list (protects free quota)**

- Firestore rule checks `config/access.uids` before allowing any read or write under `users/{uid}`
- First-run flow: `locked` starts `false`. First sign-up triggers a **Firestore transaction** that atomically checks `locked === false`, writes the uid to `uids[]`, and sets `locked = true`. If the transaction fails (race), the second user gets an error and is told to contact the owner.
- Later family members: owner adds their uid to `config/access.uids` via Firebase console (documented in README)

**Authentication**

- Sign up with username and password; that is all the user remembers
- Synthetic email: `${username}@supercal.invalid` — never used to send mail; no email verification, no password-reset email, no phone auth
- Browser derives keys using Argon2id (parameters pinned above) and HKDF; auth key sent to Firebase, wrapping key stays in memory
- Sessions use Firebase persistent sign-in (IndexedDB); installed PWA stays logged in across restarts and works offline

**Encryption**

- On sign-up: generate a random 256-bit data key (`crypto.getRandomValues`)
- Wrap the data key with the wrapping key (AES-KW) and store in `KeyBundle` in Firestore
- Wrap the data key a second time with a one-time Recovery Key and store in `KeyBundle`
- Recovery Key is shown exactly once at sign-up (copy/print, then "I saved it" confirmation). The UI says explicitly: there is no password reset and no support channel; this key is the only recovery path.
- Change password and data-key rotation are deferred to Phase 11. The login screen shows: "There is no password reset. Keep your Recovery Key safe."
- Each record encrypted with AES-256-GCM: unique random 12-byte IV, record `id` bound as additional authenticated data to prevent ciphertext swapping
- Unwrapped data key kept as a non-extractable `CryptoKey` in IndexedDB; deleted on sign-out
- On new device login: download `KeyBundle`, re-derive wrapping key from password, unwrap data key automatically — no key entry required

**Tests (Phase 1B)**

- Encrypt → decrypt round trip produces identical plaintext
- Wrong password cannot unwrap the key
- Recovery Key can unwrap the data key
- Login on a simulated new device (fresh IndexedDB) unwraps key automatically after sign-in
- Zero-knowledge test: sign up, write one record, assert every document in the Firestore emulator under `users/{uid}` contains no plaintext user data fields (only `iv`, `ciphertext`, `createdAt`, `deviceId`)

---

### Phase 1C: Sync engine, Firestore rules and devices

**What this phase delivers**: two devices that exchange data through encrypted batches and converge to the same state.

**Sync engine**

- All edits save instantly to IndexedDB and go into the outbox; app works fully offline
- Outbox items are coalesced and uploaded as one encrypted batch document at most once every ~10 seconds and on app hide/close (Page Visibility API). One batch holds hundreds of record changes. Compression (fflate) before encryption.
- Each device listens only to the `head` document. When `latestBatchAt` changes, the device fetches only new batches (ordered by `createdAt`), decrypts and applies them.
- Conflicts: last-writer-wins per record using a hybrid logical clock embedded in `updatedAt`. Deletes are tombstones. For `DayNote` text only: if two offline devices edit the same note, keep both versions as a conflict copy with a UI prompt to resolve.
- Compaction: when batch count exceeds a threshold (e.g. 50), one device writes a new encrypted snapshot (chunked into ~700 KB parts) and deletes old batches in a Firestore transaction; new devices read one snapshot + a few recent batches.
- Derived data (balances, forecast, financial dates) is never included in batches.
- Outbox retry: exponential backoff starting at 5 s, doubling, capped at 5 min, max 10 retries. After 10 failures the item moves to a dead-letter list and the sync status indicator shows an error with the option to retry manually or discard.
- Sync status indicator visible in the app header: synced / syncing / offline / error. "Sync now" button. Error log screen.
- Usage page: real-time estimates of daily reads, writes and storage against Spark limits. Warning banner when storage reaches 800 MB (80% of 1 GiB).

**Devices screen**

- Every device registers itself under `users/{uid}/devices` on first sync: name (auto-detected), lastActive, fcmToken, fcmTokenUpdatedAt
- FCM token is refreshed on every app open and updated in Firestore if changed (handles iOS token rotation after reinstall)
- "Revoke" marks a device revoked; that device wipes its IndexedDB keys and signs out on next open or sync check

**Firestore security rules**

- `users/{uid}` subtree: only the authenticated user whose uid matches, and only if uid is in `config/access.uids`
- Rules validate: documents contain only allowed fields; `ciphertext` fields are strings under the size cap; `keybundle` cannot be deleted; `config/access` can only be written by the first registered uid (enforced by the first-run transaction)
- Rules tests (`@firebase/rules-unit-testing`): other users blocked, anonymous blocked, users not on the allow-list blocked, unexpected fields rejected, oversized documents rejected, keybundle deletion blocked

**Tests (Phase 1C)**

- Two simulated devices converge through batches: device A writes, device B receives and decrypts, state matches
- Snapshot compaction: many batches compact to one snapshot; new device reads snapshot and arrives at same state
- Offline outbox replays: write while offline, go online, verify upload and sync to second device
- Conflict cases: same record edited on two offline devices, last updatedAt wins; DayNote conflict copy created
- Outbox dead-letter: after 10 failures, item is marked dead and UI shows error

**Playwright e2e (after Phase 1C is otherwise stable)**

- Two Playwright browser contexts against the Firebase emulators
- Device A creates a record → device B receives it after head poll
- Device A deletes a record → tombstone reaches device B
- Both devices offline, then reconnect → converge correctly

---

### Phase 1D: FCM, push notifications and reminder jobs

**What this phase delivers**: push notifications arrive even when the app is closed.

- Custom service worker (via vite-plugin-pwa) handles FCM `push` events, decrypts the payload with the device's data key, shows the notification. If the key is unavailable (device logged out), shows "You have a reminder — open the app".
- The app writes `ReminderJob` records for all events in the next 14 days on app open and whenever reminders change. `fireAt` is stored in plaintext (intentional — allows the script to query without decrypting). Details are encrypted.
- `reminders.yml` GitHub Actions cron runs the Node.js script in `/reminders`:
  - Query Firestore for `ReminderJob` where `fireAt <= now` and `sentAt == null`
  - For each job, send an FCM data message with the encrypted payload to all non-revoked devices of that user
  - Set `sentAt` to prevent double delivery
- Also runs the same due check in-app when the app is open (so in-app reminders are on time regardless of cron delay)
- **iOS install prompt**: if the app is running in a browser (not installed), show a banner guiding the user to install the PWA. iOS 16.4+ required for push; document this in Settings and README.
- **Push status indicator** in Settings: shows whether this device is registered for push, the last token refresh time, and a "Test push" button.
- GitHub Actions 60-day inactivity cutoff: documented in README with instructions to re-enable and a suggestion to make a small commit or trigger a manual workflow run monthly.
- Timing note (documented in README and Settings): reminders arrive within ~5–15 min of their scheduled time on a public repo, up to ~30 min on a private repo. Default reminder offsets are "day before" and "morning of" for this reason.

**Tests (Phase 1D)**

- Reminder script selection logic (using emulator): due jobs sent, already-sent jobs skipped, future jobs skipped, expired jobs (past 24 h) skipped
- In-app reminder fires when app is open and event is due

---

### Phase 2: Calendar, notes and reminders

- Month, week, agenda and year views; day view with colored category dots
- Events: birthdays, anniversaries, special days with yearly repeat and age / "Nth anniversary" label, countdowns ("42 days to go"), gift notes on birthdays
- Daily note per date (text, checklist, mood, tags, photos); shown in the day view; full-text search across notes
- Categories with colors, search and filters
- Reminders: day before, same day, custom offsets, snooze, overdue reminders, quiet hours
- Morning digest: "today: 2 events, 3 tasks, 1 bill due"
- Holidays and festivals for the chosen country (bundled static data, no network call)

---

### Phase 3: Profile and financial setup

- **First-run setup wizard**: walks through accounts with opening balances, credit cards, loans, FDs, RDs, investments and insurance. Skippable and resumable.
- Profile screen to add, edit and archive: accounts, credit cards, loans, FDs, RDs, investments, insurance
- Each item has a summary card: loan → remaining balance and EMIs left; FD → maturity date and amount; RD → installments paid and penalty count; card → limit used
- **Math unit tests (all with decimal.js precision)** — implemented in `src/lib/finance.ts`, tested in `src/__tests__/finance.test.ts`:
  - **EMI formula**: `EMI = P × r × (1+r)^n / ((1+r)^n − 1)` where `r = annualRate / 1200`, `n = tenureMonths`
  - **Full amortization schedule**: each row: `interest = balance × r`, `principal = EMI − interest`, `closing = balance − principal`
  - **Loan prepayment** (`reduceTenure = true`): `new_n = ceil(−ln(1 − newBalance × r / EMI) / ln(1+r))`; (`reduceTenure = false`): recalculate EMI at same remaining months
  - **Floating rate change**: find `remaining_balance` at change date, recalculate EMI; tenure stays same
  - **EMI holiday**: balance grows as `balance × (1+r)^holiday_months`; tenure extends by same amount; EMI unchanged
  - **FD maturity — cumulative** (`payoutOption = 'at_maturity'`): `monthly: P×(1+r/1200)^(12t)`, `quarterly/cumulative: P×(1+r/400)^(4t)`, `half_yearly: P×(1+r/200)^(2t)`, `annual: P×(1+r/100)^t`; where `t = tenure_years`. Net = gross − gross_interest × tdsRate/100
  - **FD maturity — tenure variants**: `tenureMonths → t = months/12`, `tenureDays → t = days/365`, `maturityDate → t = daysBetween/365`
  - **FD — non-cumulative payout** (`payoutOption = 'monthly'` or `'quarterly'`): `gross_per_payout = P × r / (100 × periods_per_year)`; net = gross × (1 − tdsRate/100); at maturity: principal P returned (not interest)
  - **FD premature withdrawal**: `effective_rate = max(0, interestRate − penaltyRate)`; apply cumulative formula with effective rate and actual elapsed tenure
  - **RD maturity (Indian bank quarterly compounding)**: `q = (1 + r/400)^(1/3)`; ideal: `R × q × (q^n − 1) / (q − 1)`; actual: sum `R × q^(n−k+1)` for each non-missed installment k; deduct `n_missed × R × penaltyRate/100`
  - **CardEMI flat rate**: `installment = (P + fee + gst + P × r_monthly × n) / n`
  - **CardEMI reducing balance**: standard EMI formula using monthly rate; `outstanding_principal` after k payments = loan amortization remaining balance
  - **Statement cycle**: if `purchase_day ≤ statementDay` → close in same month, else next month; clamp to last day of month if needed; `due = close + dueDay days`; CardEMI installment N → `close_date = startStatementCloseDate + (N−1) months`
- Financial dates on the calendar (computed, never stored): RD debits, loan EMIs, card EMIs, card statement and due dates, FD/RD maturity dates, insurance premiums, SIP dates, bill due dates
- Each financial date shows: icon, color, name, amount, account affected; tap for details; status `expected / paid / missed`; mark as paid directly from the calendar
- "Finance" layer toggle on the calendar; reminders default to 2 days before and on the day
- Weekend/holiday shift rule per item: `none | prev_working | next_working`; uses the bundled holiday list for the user's configured country

---

### Phase 4: Transactions, balances and reconciliation

- Quick-add: amount, category, type, account, tags, note, receipt photo
- Types: income, expense, transfer, refund (linked to original purchase), cashback, failed payment reversal, adjustment
- Every transaction tied to an account; `currentBalance` computed as opening balance + all non-deleted transactions sorted by date
- Daily ledger: balance per account after each day
- Recurring transactions (salary, subscriptions, SIPs); confirm-to-post for loan EMIs and RD debits
- Reconciliation: "my bank shows X" creates an adjustment entry and records the difference
- Budgets per category with overspend warnings
- Auto-category from note text (rule-based, `ImportRule` table, learns from choices)
- Duplicate detection (same amount + same account + within 2 days + same category), bulk edit, reimbursable and tax-deductible tags
- Recalculate all balances and the forecast when any transaction is edited or deleted

---

### Phase 5: Credit card engine

- Card spends add to the card's outstanding balance in the correct statement cycle; they do not affect the bank balance directly
- Statement cycle engine: given a purchase date and the card's `statementDay`, compute which statement period the purchase falls into and its `dueDay`
- `CardEMI` anchor: `startStatementCloseDate` is the close date of the first statement that includes installment 1. All future installments are computed from this date + N statement cycles.
- Per card: unbilled spend, last statement balance, next due date, available limit, utilisation alert at 30% / 80%
- Partial and minimum payments: remaining balance rolls over with monthly interest (`interestRateMonthly`); late fee applied if full minimum due is unpaid by due date
- Convert a purchase to EMI: principal, rate, processing fee, GST, tenure; installments feed future statements; foreclosure and prepayment
- Paying a card bill = transfer from `payingAccountId` to the card account
- Reward points tracker (manual entry)
- Alert before due date: exact amount due, which account it comes from
- **Unit tests**: flat-rate EMI installment, reducing-balance EMI installment, flat-rate outstanding principal after k payments, statement cycle (purchase before close, purchase after close, month-end clamping for Feb/short months), `card_emi_close_date` for installment N, late fee trigger, interest on rollover, foreclosure calculation

---

### Phase 6: Forecast

- Next 12 months per account: opening balance, projected inflows, projected outflows, closing balance, **minimum balance required** to cover all debits on each day within the month
- Day-level view within any month to catch short dips even if the month end is positive
- Outflows projected: card statements (with EMIs and rollovers), loan EMIs, RD debits, bills, subscriptions, insurance premiums, SIPs, recurring expense transactions
- Inflows projected: income sources, FD/RD maturity payouts, non-cumulative FD periodic interest payouts
- **FD forecast rules**:
  - Cumulative FD: one inflow of `net_maturity` on `fd_maturity_date()` if maturity falls within the 12-month window; `autoRenew = true` does not suppress the inflow — the user manually decides whether to reinvest
  - Non-cumulative FD: recurring inflow of `net_per_payout` on each payout date in the window; plus a separate inflow of principal P on the maturity date if it falls in the window
  - Premature withdrawal (what-if mode only): one-off inflow of the premature net amount
- **RD forecast rules**:
  - Monthly outflow of `monthlyInstallment` on `debitDay` for each future month the RD is running (skips already-missed installments)
  - One inflow of `rd_net_maturity()` on the maturity date if it falls in the window; maturity is recomputed live from the current `installments[]` state so missed installments reduce the projected amount automatically
- Variable income: `safeEstimateAmount` computed at forecast time as the minimum of actual income recorded in the last 6 months for that source (override per source)
- Variable spend: estimated per category from the last 3–6 months' average; override per category
- Yearly and irregular expenses spread as sinking funds: show the monthly set-aside amount and the full expense in its due month
- Shortfall warnings: amount needed, date of shortfall, which account
- What-if mode: simulate a hypothetical purchase, new EMI, new loan, prepayment or income change without saving
- Forecast items appear on the calendar styled as "expected" (dashed border), distinct from actual transactions
- **Unit tests**: 12-month totals match sum of individual items; FD cumulative maturity inflow on correct date; FD non-cumulative payout dates and amounts; FD principal-at-maturity for non-cumulative; RD 12 monthly outflows + 1 maturity inflow; RD maturity reduced when installments missed; edge cases (Feb 28/29, day-31 months, overlapping EMI and bill on same day)

---

### Phase 7: Reports and graphs

- Date range picker: this month, last month, last 7/30/90 days, custom
- Pie/donut by category; monthly income vs expense bar chart; spending trend line
- Spending breakdown by account, payment method, tag, merchant, day of week
- Compare two periods side by side; daily spending heatmap on the calendar view
- Top categories and biggest individual expenses
- Savings rate; emergency fund target (3× / 6× monthly expenses)
- Monthly summary and yearly report
- Tax summary: 80C contributions, interest income (FD), tax-tagged expenses
- Export as PDF and CSV; save custom filter sets

---

### Phase 8: Recurring tasks

- Flexible repeats: daily, weekdays only, every N days/weeks, specific weekdays, monthly on date, last day of month (rrule)
- Today view checklist: done / skipped with note; history; streaks and completion rate
- Priority levels and optional time-of-day; tasks appear in the calendar day view
- Reminders (via the existing push system)

---

### Phase 9: Bills, insurance, investments and net worth

- Bills with paid/unpaid status feeding the calendar and forecast; persistent alerts for overdue critical bills
- Subscription tracker: renewals, monthly and annual totals
- Insurance tracker: policies, premiums, renewal alerts, coverage summary, attached policy documents
- Investments: SIPs, mutual funds, stocks with manually updated current value
- Savings goals with progress bars and projected completion date
- Net worth = accounts + FD + RD + investments − loans − card outstanding; historical chart
- Combined day/month view: events, tasks, notes and financial items together
- Split expenses and lent/borrowed tracker with settlement

---

### Phase 10: Time-savers

- Import bank/UPI statements (CSV, PDF) with merchant rules for auto-categorising (`ImportRule`)
- Receipt scan with OCR amount extraction (tesseract.js)
- Home screen widget shortcut and quick-add share target
- Gift ideas and photo attachments for events
- Document attachments for FDs and insurance policies (compressed, encrypted, stored as `BlobChunk`)

---

### Phase 11: Security, polish and later items

- Extra app lock on this device: passcode or biometric via WebAuthn, on top of Firebase login
- Change password and data-key rotation (key bundle versioning allows this)
- Dark mode and themes; empty/loading/error states; accessibility pass; performance profiling
- Multi-currency and time zones
- Multiple profiles (personal, family, business)

---

## Definition of done

- Pushing to `main` deploys the app to `web.app`; everything runs on Firebase Spark plus GitHub with no other service
- I can create a user, log in, and the installed PWA on my phone stays logged in across restarts
- Data syncs between two devices; every Firestore document under `users/{uid}` contains only ciphertext (verified by the zero-knowledge test)
- On a new device, only username and password are needed; a wrong password cannot open data; the Recovery Key can restore the account without data loss
- Birthdays show yearly with age; daily notes work; in-app reminders fire on time; push reminders arrive within the documented delay (installed PWA, FCM, GitHub cron)
- Backup and restore works; Recovery Key can open the backup file
- Setup wizard captures accounts, cards, loans, FDs, RDs with opening balances
- RD debits, loan EMIs, card statement/due dates and maturity dates appear on the calendar automatically
- Transactions tied to accounts; balances correct after edits; reconciliation works
- Card purchase converted to EMI appears in the correct future statements; partial payment and late fee modelled correctly
- Forecast shows the balance needed for each of the next 12 months with shortfall warnings and what-if mode
- Reports show the category pie for "last month" and other date ranges
- All unit tests pass; Playwright e2e sync test passes against emulators
