/**
 * SuperCalendar reminder sender — Phase 1D
 *
 * Runs as a GitHub Actions cron job every 5 minutes.
 *
 * Steps:
 *  1. Query all users (config/access.uids)
 *  2. For each user: query reminderJobs where fireAt <= now AND sentAt == null
 *  3. Send FCM data message to every non-revoked device the user has
 *  4. Set sentAt on each job
 *
 * FCM data message carries encrypted payload (iv + ciphertext) so the app
 * can decrypt it with the in-memory data_key once opened. The service worker
 * receives the push and shows a generic "open the app" notification.
 */

import { initializeApp, cert } from 'firebase-admin/app'
import { getFirestore, Timestamp } from 'firebase-admin/firestore'
import { getMessaging } from 'firebase-admin/messaging'
import { select_jobs_to_send } from './reminder_logic.js'

// ── Bootstrap ─────────────────────────────────────────────────────────────────

const creds_json = process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON
if (!creds_json) {
  console.error('Missing GOOGLE_APPLICATION_CREDENTIALS_JSON env var')
  process.exit(1)
}

const service_account = JSON.parse(creds_json)
initializeApp({ credential: cert(service_account) })

const db        = getFirestore()
const messaging = getMessaging()
const now       = new Date()
const now_iso   = now.toISOString()

// ── Helpers ───────────────────────────────────────────────────────────────────

async function get_allowed_uids() {
  const snap = await db.doc('config/access').get()
  if (!snap.exists) return []
  const data = snap.data()
  return Array.isArray(data?.uids) ? data.uids : []
}

async function get_device_tokens(uid) {
  const devices_snap = await db.collection(`users/${uid}/devices`).get()
  const tokens = []
  for (const d of devices_snap.docs) {
    const device = d.data()
    if (!device.revoked && device.fcmToken) {
      tokens.push(device.fcmToken)
    }
  }
  return tokens
}

async function get_pending_jobs(uid) {
  // Query only on fireAt (single-field, auto-indexed) to avoid needing a composite index.
  // Filter sentAt === null in memory.
  const snap = await db.collection(`users/${uid}/reminderJobs`)
    .where('fireAt', '<=', now_iso)
    .get()
  return snap.docs
    .map(d => ({ id: d.id, ref: d.ref, ...d.data() }))
    .filter(j => j.sentAt === null)
}

async function send_to_devices(tokens, job) {
  if (tokens.length === 0) return
  // Send one multicast message per batch of ≤500 (FCM limit)
  const batch_size = 500
  for (let i = 0; i < tokens.length; i += batch_size) {
    const batch = tokens.slice(i, i + batch_size)
    const response = await messaging.sendEachForMulticast({
      tokens: batch,
      // Data-only push: no notification key; SW onBackgroundMessage handles display.
      data: {
        jobId:      job.id,
        iv:         job.iv         ?? '',
        ciphertext: job.ciphertext ?? '',
      },
    })
    // Log stale tokens for visibility (we don't remove them here — the app
    // refreshes the token on next open via register_fcm_device).
    response.responses.forEach((r, idx) => {
      if (!r.success) {
        const code = r.error?.code ?? 'unknown'
        console.warn(`Token ${batch[idx].slice(0, 8)}… → ${code}`)
      }
    })
  }
}

// ── Main ──────────────────────────────────────────────────────────────────────

async function main() {
  const uids = await get_allowed_uids()
  if (uids.length === 0) {
    console.log('No users found.')
    return
  }

  let total_sent = 0

  for (const uid of uids) {
    const raw_jobs = await get_pending_jobs(uid)
    if (raw_jobs.length === 0) continue

    const jobs_to_send = select_jobs_to_send(raw_jobs, now)
    if (jobs_to_send.length === 0) continue

    const tokens = await get_device_tokens(uid)

    // Firestore batch for marking sentAt (max 500 ops per batch)
    const batch = db.batch()

    for (const job of jobs_to_send) {
      await send_to_devices(tokens, job)
      batch.update(job.ref, { sentAt: now_iso })
      total_sent++
    }

    // Also mark expired jobs (sentAt still null but past 24 h window)
    for (const job of raw_jobs) {
      if (jobs_to_send.includes(job)) continue
      const fire = new Date(job.fireAt)
      const is_expired = now.getTime() - fire.getTime() > 24 * 60 * 60 * 1000
      if (is_expired && job.sentAt === null) {
        batch.update(job.ref, { sentAt: now_iso })
      }
    }

    await batch.commit()
  }

  console.log(`Done — sent ${total_sent} reminder(s) at ${now_iso}`)
}

main().catch(err => {
  console.error('Fatal error:', err)
  process.exit(1)
})
