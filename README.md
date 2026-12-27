# SuperCalendar

A personal, local-first PWA combining a calendar, daily notes, reminders, recurring tasks, expense tracking, a full financial profile (accounts, credit cards, loans, FDs, RDs, investments, insurance), reports, and a 12-month cash flow forecast. Data syncs across devices, end-to-end encrypted. Runs entirely on Firebase Spark (free, no credit card) and GitHub.

## Current phase: Phase 0 — Foundation

The app shell, navigation, local database, settings, backup/restore and demo data are working. All subsequent features build on this.

| Phase | Status | What it adds |
|---|---|---|
| Phase 0 | ✅ Done | App shell, Dexie DB, settings, backup/restore, demo data |
| Phase 1A | Pending | CI/CD pipeline wired to Firebase |
| Phase 1B | Pending | Auth, encryption, key bundle |
| Phase 1C | Pending | Sync engine, Firestore rules, devices |
| Phase 1D | Pending | FCM push notifications, reminders |
| Phase 2–11 | Pending | Calendar, finance, forecast, reports, … |

---

## Free-tier deployment: step-by-step

Everything runs on **Firebase Spark** (free, no credit card) and **GitHub** (free for public repos).

### Step 1 — Fork / clone to your GitHub account

The repo is already at [https://github.com/prasadjalsa/Supercalendar](https://github.com/prasadjalsa/Supercalendar).

### Step 2 — Create a Firebase project

1. Go to [https://console.firebase.google.com](https://console.firebase.google.com)
2. Click **Add project** → give it a name (e.g. `supercalendar-prod`) → continue through the wizard (disable Google Analytics if you like)
3. In your new project:
   - **Build → Authentication** → Get started → Enable **Email/Password** provider
   - **Build → Firestore Database** → Create database → choose a region close to you → start in **production mode**
   - **Hosting** → Get started → follow the prompts (you don't need to install Firebase CLI locally yet)
4. **Add a web app**: Project Settings (gear icon) → Your apps → `</>` Add app → name it `supercalendar-web` → Register app
5. Copy the `firebaseConfig` object shown. You will need these values in Step 4.

### Step 3 — Update `.firebaserc`

Edit `firebase/.firebaserc` and replace `YOUR_FIREBASE_PROJECT_ID` with your actual project ID (e.g. `supercalendar-prod`).

```json
{
  "projects": {
    "default": "supercalendar-prod"
  }
}
```

Commit and push this change.

### Step 4 — Add GitHub Secrets

Go to your GitHub repo → **Settings → Secrets and variables → Actions → New repository secret**.

Add each of these secrets (values come from the `firebaseConfig` you copied in Step 2):

| Secret name | Where to find it |
|---|---|
| `VITE_FIREBASE_API_KEY` | `apiKey` in firebaseConfig |
| `VITE_FIREBASE_AUTH_DOMAIN` | `authDomain` in firebaseConfig |
| `VITE_FIREBASE_PROJECT_ID` | `projectId` in firebaseConfig |
| `VITE_FIREBASE_STORAGE_BUCKET` | `storageBucket` in firebaseConfig |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | `messagingSenderId` in firebaseConfig |
| `VITE_FIREBASE_APP_ID` | `appId` in firebaseConfig |
| `VITE_FIREBASE_VAPID_KEY` | Added in Phase 1D — skip for now |
| `FIREBASE_DEPLOY_KEY` | Service account JSON — see below |
| `FIREBASE_REMINDER_KEY` | Service account JSON — see below |

> **Note:** The Firebase web config values (`apiKey`, `projectId`, etc.) are **public identifiers**, not secrets. It is safe and normal to store them in GitHub Secrets or even directly in your code. Security comes from Firestore rules, not from hiding these values.

### Step 5 — Create two service accounts

You need two service accounts with minimal permissions:

**Deploy service account** (`FIREBASE_DEPLOY_KEY`):
1. Firebase console → Project Settings → Service accounts → **Manage service account permissions** (links to Google Cloud IAM)
2. IAM → Service Accounts → Create Service Account → name: `supercal-deploy`
3. Grant roles: **Firebase Hosting Admin** + **Cloud Datastore User**
4. Create and download a JSON key → paste the entire JSON as the `FIREBASE_DEPLOY_KEY` secret

**Reminder service account** (`FIREBASE_REMINDER_KEY`):
1. Create another service account → name: `supercal-reminders`
2. Grant roles: **Firebase Cloud Messaging Admin** + **Cloud Datastore User**
3. Download JSON key → paste as `FIREBASE_REMINDER_KEY` secret

### Step 6 — Push to main and open the app

1. Push any change to `main` (or the `.firebaserc` change from Step 3)
2. GitHub Actions will: run tests → build the app → deploy Firestore rules → deploy to Firebase Hosting
3. The deploy URL is `https://YOUR_PROJECT_ID.web.app`
4. Open that URL on your phone browser → tap **Share → Add to Home Screen** (iOS) or the install prompt (Android)

### Step 7 — First run

1. Open the installed PWA
2. Tap **Profile → Load demo data** to populate the app with realistic Indian financial data and see all screens
3. Tap **Profile → Settings** to configure your currency, week start, and country

---

## Reminder delivery timing

| Repo type | Cron interval | Expected delay |
|---|---|---|
| Public | every 5 min | ~5–15 min after scheduled time |
| Private | every 30 min | ~30–45 min after scheduled time |

Most reminders (birthdays, bill due dates, EMIs) are day-level, so this delay is acceptable. The app also checks for due reminders on open, so if you have the app open the reminder fires instantly.

> **60-day inactivity warning**: GitHub disables scheduled workflows in public repos with no activity for ~60 days. If your reminders stop arriving, go to **Actions → Send reminders → Enable workflow** in the GitHub UI, or push any small commit.

---

## iOS notes

Push notifications on iOS require:
- iOS 16.4 or later
- The PWA installed to the Home Screen (not opened in Safari browser)
- Notification permission granted

An install prompt guides you through this when you first open the app in Safari.

---

## Firebase Spark plan limits

| Resource | Free limit | Design target |
|---|---|---|
| Firestore storage | 1 GiB | < 500 MB for typical personal use |
| Firestore reads | 50 K/day | Batched sync keeps this low |
| Firestore writes | 20 K/day | Coalesced batches, ~1 write per 10 s |
| Hosting storage | 10 GB | App bundle < 2 MB |
| Hosting transfer | ~360 MB/day | Served from CDN cache |
| FCM messages | Unlimited | — |

The app shows a live usage estimate under Profile → Usage (added in Phase 1C). A warning banner appears when Firestore storage reaches 800 MB.

If you exceed the free limits, you need to upgrade to the **Blaze plan** (pay-as-you-go, requires a credit card). For a personal + family app, this is very unlikely.

---

## Local development (optional)

If you want to run the app locally:

```bash
# Install Firebase CLI globally (one time)
npm install -g firebase-tools

# Install app dependencies
cd app && npm install

# Run the dev server
npm run dev
# → http://localhost:5173

# Run tests
npm test

# Run Firebase emulators (Auth + Firestore + Hosting)
cd ../firebase && firebase emulators:start
```

---

## Assumptions

- Reminder cron interval is `*/5` for a public repo. Change to `*/30` in `.github/workflows/reminders.yml` if the repo is private.
- Currency defaults to INR (₹) and country to India. Change in Settings.
- Encryption (Phase 1B) is not yet implemented. The backup file is plain JSON in Phase 0.
- Change-password and data-key rotation are deferred to Phase 11. Keep your Recovery Key (shown once at sign-up in Phase 1B) safe — there is no password reset.
