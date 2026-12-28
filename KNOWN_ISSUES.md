# Known Issues — SuperCalendar

Check this file before diagnosing a reported error. It may already be documented.

---

## TS: `noUnusedLocals` / `noUnusedParameters` are strict

**Symptom:** CI fails with `TS6133: 'X' is declared but its value is never read.`  
**Cause:** TypeScript strict mode (`noUnusedLocals: true`, `noUnusedParameters: true`) is on. Any import or variable that is declared but not referenced causes a build error — including type-only imports that are only used in inferred positions.  
**Fix:** Remove unused imports/variables. Use `import type { X }` for type-only imports to avoid this in some cases.  
**Examples seen:**
- `differenceInMonths` imported in `forecast.ts` but only used in `ReportsPage.tsx` — removed from forecast.ts (2026-12)
- `save_investment` imported in `ProfilePage.tsx` but saving is handled inside `InvestmentForm` — removed from ProfilePage (2026-12)

---

## Loan type: `lastEmiDateOverride` must be optional

**Symptom:** CI fails with `TS2322: Type '... lastEmiDateOverride?: string | null | undefined' is not assignable to type 'Loan'`.  
**Cause:** Test helpers (`base_loan`) and demo data use `Partial<Loan>` spreads. If `lastEmiDateOverride` is a required field (`string | null`), `undefined` from the spread is not assignable.  
**Fix:** Keep `lastEmiDateOverride?: string | null` (optional) in `types.ts`. The `??` fallback in `forecast.ts` handles `undefined` correctly.  
**File:** `app/src/lib/types.ts`

---

## RD installment status and balance growing

**Symptom:** Opening balance grows each month in the forecast even when no income is added.  
**Cause:** RD installments with status other than `'scheduled'` or `'shifted'` are excluded from the forecast outflows. If an installment is marked `'paid'` but the account balance has not been manually adjusted, the account balance still reflects the pre-debit amount.  
**Model:** This app uses a manual balance model — `openingBalance` on `Account` is the current balance set by the user, not computed from transactions. The forecast starts from that balance.  
**Fix:** After confirming an RD debit, update the linked account's balance in MoneyPage. The forecast will then show the correct opening.

---

## CC statement amount editable once per cycle

**Symptom:** After a statement is billed, the amount field disappears — user cannot correct a wrong entry.  
**Fix (implemented 2026-12):** "Edit" link added next to remaining/paid status in MoneyPage. Editing preserves `lastStatementPaid` and `lastStatementCloseDate`; only `lastStatementAmount` is updated.  
**File:** `app/src/pages/MoneyPage.tsx`

---

## Week view: cross-month weeks miss events from adjacent month

**Symptom:** In Calendar → Week view, if the week spans two months (e.g., Mon 29 Dec – Sun 4 Jan), events on the January days are not shown.  
**Cause:** `list_events_for_month(year, month)` only loads the month of `current`. January days fall outside the loaded month.  
**Workaround:** Navigate to January to see those events, or use the List view.  
**Status:** Known limitation; not fixed.

---

## Financial date notifications require app open for first schedule

**Symptom:** A newly added loan's EMI does not get a push notification on the first day.  
**Cause:** `schedule_reminder_jobs` runs in `CalendarPage`'s `useEffect` on mount. If the user never opens CalendarPage after adding a loan in ProfilePage, the ReminderJob is never written to Firestore.  
**Workaround:** Opening CalendarPage after adding any financial instrument triggers scheduling.  
**Status:** Known limitation; a future fix could schedule from ProfilePage on save.

---

## CI failure: extra `)}` after IIFE dot renderer in CalendarPage

**Symptom:** CI fails with `TS1381: Unexpected token. Did you mean '{' or '}'?` on a line in `render_day_cell`.  
**Cause:** The task-dot renderer uses an IIFE pattern `{has_tasks && (() => { ... })()}`. After the IIFE closing `})()}`, a stray `)}` was left over — likely from an earlier version that had a wrapping `()`. TypeScript sees the `)` as an unexpected token inside JSX.  
**Fix:** Remove the extra `)}` immediately after `})()}`.  
**File:** `app/src/pages/CalendarPage.tsx`, `render_day_cell`  
**Seen:** 2026-12-28 (commit 24aa7cb). Fixed same day.

---



**Symptom:** `gh run list` fails with `command not found`.  
**Fix:** `brew install gh && gh auth login` — then CI status can be checked from the terminal.

---

_Last updated: 2026-12-28_
