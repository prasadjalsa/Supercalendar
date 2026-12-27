# Super Calendar — Tools and Dependencies

All packages are for the Firebase Spark plan + GitHub stack only.
Ask before adding anything not listed here.

---

## `/app` — PWA frontend

### Framework and build

| Package | Version constraint | Purpose |
|---|---|---|
| `react` | ^18 | UI framework |
| `react-dom` | ^18 | DOM renderer |
| `typescript` | ^5 | Type safety |
| `vite` | ^5 | Build tool and dev server |
| `vite-plugin-pwa` | ^0.20 | PWA manifest, Workbox service worker, offline cache |
| `workbox-window` | ^7 | Client-side service worker registration and updates |

### Styling

| Package | Purpose |
|---|---|
| `tailwindcss` | Utility-first CSS |
| `postcss` | CSS processing (required by Tailwind) |
| `autoprefixer` | Vendor prefixes (required by Tailwind) |

### Routing and navigation

| Package | Purpose |
|---|---|
| `react-router-dom` | ^6 — Client-side routing, bottom nav |

### Local storage (IndexedDB)

| Package | Purpose |
|---|---|
| `dexie` | ^3 — IndexedDB wrapper with schema versioning, transactions, queries |

### Cryptography

| Package | Purpose |
|---|---|
| `hashwasm` | Argon2id WASM implementation — key derivation from username + password |
| Browser `SubtleCrypto` | Native API — AES-256-GCM encrypt/decrypt, AES-KW key wrap/unwrap, HKDF, `getRandomValues`. No package needed. |

### Compression (before encryption)

| Package | Purpose |
|---|---|
| `fflate` | Fast DEFLATE compression in WASM — compress record batches before encrypting to reduce Firestore document size |

### Dates and recurrence

| Package | Purpose |
|---|---|
| `date-fns` | Date arithmetic, formatting, parsing, locale support |
| `rrule` | RFC 5545 recurrence rules — used for recurring events, tasks and transactions |

### Money math

| Package | Purpose |
|---|---|
| `decimal.js` | Arbitrary-precision decimal — all financial calculations; round to 2 dp only at display |

### Charts

| Package | Purpose |
|---|---|
| `recharts` | Pie/donut, bar, line and area charts for reports and forecast |

### Firebase (client SDK — modular tree-shakeable)

| Package | Purpose |
|---|---|
| `firebase` | Modular v9+ SDK: `firebase/auth`, `firebase/firestore`, `firebase/messaging` |

### OCR (Phase 10 only — add then)

| Package | Purpose |
|---|---|
| `tesseract.js` | In-browser OCR for receipt scanning |

---

## `/reminders` — GitHub Actions cron script (Node.js)

| Package | Purpose |
|---|---|
| `firebase-admin` | Server-side Firestore queries and FCM message sending; used only in this script |

---

## `/firebase` — Rules and emulator config

| Tool | Purpose |
|---|---|
| `firebase-tools` (CLI, global) | Deploy Hosting, Firestore rules and indexes; run emulators locally |
| `@firebase/rules-unit-testing` | Test Firestore security rules against the emulator without deploying |

---

## Testing

| Package | Purpose |
|---|---|
| `vitest` | Unit and integration test runner (matches Vite's config) |
| `@vitest/ui` | Browser-based test UI (optional, development convenience) |
| `jsdom` | DOM environment for Vitest (simulates browser APIs in Node) |
| `@playwright/test` | End-to-end tests — two-device sync against Firebase emulators |
| `idb` | Lightweight IndexedDB helper used in test helpers to inspect Dexie state |

---

## GitHub Actions — runtime environments

| Environment | Used for |
|---|---|
| `node:20` | All workflows — build, test, deploy, reminder script |
| `ubuntu-latest` | CI runner for all jobs |

---

## Native browser APIs used (no npm package)

| API | Used for |
|---|---|
| `SubtleCrypto` | AES-256-GCM, AES-KW, HKDF, random IV generation |
| `IndexedDB` | Local-first storage (via Dexie) |
| `Service Worker` | Offline caching (Workbox) and FCM push (custom handler) |
| `Notification` | Showing push notifications |
| `Page Visibility API` | Trigger sync flush when app goes to background |
| `Web App Manifest` | PWA install and home screen icon |
| `Navigator.onLine` | Detect offline state for outbox logic |

---

## Explicitly not used

- Cloud Functions
- Cloud Storage (Firebase)
- Google Drive
- Any email service
- Any paid plan or any service outside Firebase Spark + GitHub
- `redux`, `mobx`, `zustand`, `jotai` — state lives in Dexie + React context; add one only if a clear need arises
- `lodash`, `moment`, `luxon` — `date-fns` covers all date needs
- Any CSS-in-JS library — Tailwind only

---

## Version pinning rule

All packages are pinned to a minor version range (e.g. `^18.0.0`). Lock file (`package-lock.json` or `pnpm-lock.yaml`) is committed. `hashwasm` and `firebase` versions are pinned exactly (`x.y.z`) because breaking changes in either are security-sensitive.
