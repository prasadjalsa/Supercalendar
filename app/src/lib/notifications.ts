import { getToken, onMessage } from 'firebase/messaging'
import { doc, setDoc, getDoc, deleteDoc, collection, getDocs, query, where, updateDoc } from 'firebase/firestore'
import { get_messaging, remote_db } from './firebase'
import { encrypt_json, decrypt_json } from './crypto'
import { getSettings } from './settings'
import type { ReminderJob } from './types'
import { classify_job } from './reminder_utils'
import type { UpcomingReminder } from './calendar'
import { addDays } from 'date-fns'

const LS_DEVICE_ID = 'sc_device_id'

// ── Device helpers ────────────────────────────────────────────────────────────

export function get_or_create_device_id(): string {
  let id = localStorage.getItem(LS_DEVICE_ID)
  if (!id) {
    id = crypto.randomUUID()
    localStorage.setItem(LS_DEVICE_ID, id)
  }
  return id
}

function detect_device_name(): string {
  const ua = navigator.userAgent
  const os = /iPhone|iPad/i.test(ua) ? 'iOS'     :
             /Android/i.test(ua)      ? 'Android' :
             /Mac/i.test(ua)          ? 'Mac'     :
             /Windows/i.test(ua)      ? 'Windows' :
             /Linux/i.test(ua)        ? 'Linux'   : 'Device'
  const br = /Edg\//i.test(ua)                        ? 'Edge'    :
             /Chrome\//i.test(ua) && !/OPR/i.test(ua) ? 'Chrome'  :
             /Firefox\//i.test(ua)                     ? 'Firefox' :
             /Safari\//i.test(ua)                      ? 'Safari'  : 'Browser'
  return `${br} on ${os}`
}

// ── Permission ────────────────────────────────────────────────────────────────

export async function request_notification_permission(): Promise<NotificationPermission> {
  if (!('Notification' in window)) return 'denied'
  if (Notification.permission !== 'default') return Notification.permission
  return Notification.requestPermission()
}

export function notification_permission(): NotificationPermission {
  if (!('Notification' in window)) return 'denied'
  return Notification.permission
}

// ── FCM device registration ───────────────────────────────────────────────────

// Registers (or refreshes) the FCM token for this device in Firestore.
// Called on app open after sign-in.
export async function register_fcm_device(uid: string): Promise<void> {
  if (!('serviceWorker' in navigator)) return
  if (Notification.permission !== 'granted') return

  const messaging = get_messaging()
  if (!messaging) return

  const sw_reg = await navigator.serviceWorker.ready

  let fcm_token: string | null = null
  try {
    fcm_token = await getToken(messaging, {
      vapidKey: import.meta.env.VITE_FIREBASE_VAPID_KEY as string,
      serviceWorkerRegistration: sw_reg,
    })
  } catch {
    // Push not supported (e.g. iOS Safari < 16.4) or not configured — silent
    return
  }
  if (!fcm_token) return

  const device_id = get_or_create_device_id()
  await setDoc(
    doc(remote_db, 'users', uid, 'devices', device_id),
    {
      name: detect_device_name(),
      lastActive: new Date().toISOString(),
      revoked: false,
      fcmToken: fcm_token,
      fcmTokenUpdatedAt: new Date().toISOString(),
    },
    { merge: true }
  )
}

// Creates (or refreshes) a minimal device record in Firestore without FCM.
// Called on login so the device appears in the devices list immediately.
export async function register_device_minimal(uid: string): Promise<void> {
  const device_id = get_or_create_device_id()
  await setDoc(
    doc(remote_db, 'users', uid, 'devices', device_id),
    { name: detect_device_name(), lastActive: new Date().toISOString(), revoked: false },
    { merge: true }
  )
}

// Updates lastActive for this device without changing the FCM token.
export async function touch_device(uid: string): Promise<void> {
  const device_id = get_or_create_device_id()
  try {
    await updateDoc(
      doc(remote_db, 'users', uid, 'devices', device_id),
      { lastActive: new Date().toISOString() }
    )
  } catch { /* device doc may not exist yet */ }
}

// ── In-app reminder check ─────────────────────────────────────────────────────

// Checks for due ReminderJobs in Firestore, decrypts each, calls on_reminder,
// then marks them as sent.  Skips quiet hours.
export async function check_in_app_reminders(
  uid: string,
  data_key: CryptoKey,
  on_reminder: (title: string, body: string) => void
): Promise<void> {
  const now = new Date()
  const now_iso = now.toISOString()

  const jobs_snap = await getDocs(
    query(
      collection(remote_db, 'users', uid, 'reminderJobs'),
      where('fireAt', '<=', now_iso)
    )
  )
  if (jobs_snap.empty) return
  const unsent_jobs = jobs_snap.docs.filter(d => d.data().sentAt === null)

  const settings = await getSettings()
  const in_quiet = is_quiet_hours(
    settings.quietHoursEnabled,
    settings.quietHoursStart,
    settings.quietHoursEnd
  )

  for (const job_doc of unsent_jobs) {
    const job = job_doc.data() as ReminderJob
    const action = classify_job(job, now)

    if (action === 'skip_expired') {
      await updateDoc(job_doc.ref, { sentAt: now_iso })
      continue
    }
    if (action !== 'send') continue

    if (!in_quiet) {
      try {
        const payload = (await decrypt_json(job.ciphertext, job.iv, data_key)) as {
          title: string
          body: string
        }
        on_reminder(payload.title, payload.body)
      } catch { /* corrupted/wrong-key job — skip */ }
    }
    await updateDoc(job_doc.ref, { sentAt: now_iso })
  }
}

// ── Foreground FCM handler ────────────────────────────────────────────────────

// Listens for FCM messages while the app is in the foreground.
// Returns an unsubscribe function.
export function setup_foreground_messaging(
  uid: string,
  data_key: CryptoKey,
  on_reminder: (title: string, body: string) => void
): () => void {
  const messaging = get_messaging()
  if (!messaging) return () => undefined

  return onMessage(messaging, (payload) => {
    const iv         = payload.data?.iv
    const ciphertext = payload.data?.ciphertext
    const job_id     = payload.data?.jobId
    if (!iv || !ciphertext) return

    void (async () => {
      if (job_id) {
        try {
          await updateDoc(
            doc(remote_db, 'users', uid, 'reminderJobs', job_id),
            { sentAt: new Date().toISOString() }
          )
        } catch { /* ignore */ }
      }
      try {
        const { title, body } = (await decrypt_json(ciphertext, iv, data_key)) as {
          title: string
          body: string
        }
        on_reminder(title, body)
      } catch { /* corrupted payload */ }
    })()
  })
}

// ── ReminderJob scheduling ────────────────────────────────────────────────────

// Writes ReminderJob documents to Firestore for all upcoming reminders.
// Called on app open and whenever events/reminders change (Phase 2+).
// Idempotent: existing jobs (same id) are not overwritten.
export async function schedule_reminder_jobs(
  uid: string,
  data_key: CryptoKey,
  reminders: UpcomingReminder[]
): Promise<void> {
  const now     = new Date()
  const horizon = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000)

  for (const r of reminders) {
    if (r.fire_at <= now || r.fire_at > horizon) continue

    const job_id  = `${r.event_id}_${r.fire_at.getTime()}`
    const job_ref = doc(remote_db, 'users', uid, 'reminderJobs', job_id)

    const existing = await getDoc(job_ref)
    if (existing.exists()) continue

    const { c, iv } = await encrypt_json({ title: r.title, body: r.body }, data_key)
    await setDoc(job_ref, { id: job_id, fireAt: r.fire_at.toISOString(), sentAt: null, iv, ciphertext: c })
  }
}

// Deletes the carry-over reminder job for a task when it is marked done today,
// so the notification doesn't fire tomorrow morning for an already-done task.
export async function cancel_task_carry_reminder(uid: string, task_id: string): Promise<void> {
  try {
    const settings     = await getSettings()
    const tomorrow_str = addDays(new Date(), 1).toISOString().slice(0, 10)
    const fire_at      = new Date(`${tomorrow_str}T${settings.reminderTime}:00`)
    const event_id     = `task_carry_${task_id}_${tomorrow_str}`
    const job_id       = `${event_id}_${fire_at.getTime()}`
    await deleteDoc(doc(remote_db, 'users', uid, 'reminderJobs', job_id))
  } catch { /* non-fatal */ }
}

// ── Notification display ──────────────────────────────────────────────────────

export function show_notification(title: string, body: string): void {
  if (Notification.permission === 'granted') {
    new Notification(title, { body, icon: '/icon.svg', badge: '/icon.svg' })
  }
}

// ── iOS install prompt helpers ────────────────────────────────────────────────

// Returns true if running on iOS Safari outside of a standalone PWA install.
export function should_show_ios_install_prompt(): boolean {
  const is_ios = /iPhone|iPad|iPod/i.test(navigator.userAgent)
  const is_standalone = ('standalone' in navigator) &&
    (navigator as unknown as { standalone: boolean }).standalone
  return is_ios && !is_standalone
}

// ── Quiet hours ───────────────────────────────────────────────────────────────

function is_quiet_hours(enabled: boolean, start: string, end: string): boolean {
  if (!enabled) return false
  const now = new Date()
  const now_min  = now.getHours() * 60 + now.getMinutes()
  const [sh, sm] = start.split(':').map(Number)
  const [eh, em] = end.split(':').map(Number)
  const s = sh * 60 + (sm ?? 0)
  const e = eh * 60 + (em ?? 0)
  if (s <= e) return now_min >= s && now_min < e
  return now_min >= s || now_min < e
}
