import { useEffect, useRef } from 'react'
import { useAuth } from '../contexts/AuthContext'
import {
  register_fcm_device,
  touch_device,
  check_in_app_reminders,
  setup_foreground_messaging,
  show_notification,
  schedule_reminder_jobs,
} from '../lib/notifications'
import {
  list_loans, list_fds, list_rds, list_investments,
  list_insurances, list_bills, list_subscriptions,
} from '../lib/money'
import { build_financial_reminders } from '../lib/financial_reminders'
import { list_tasks, get_task_log, build_task_carry_reminders } from '../lib/tasks'
import { getSettings } from '../lib/settings'
import { format } from 'date-fns'

// Sets up FCM registration, in-app reminder polling, and foreground messaging
// for the authenticated user. Runs once on sign-in.
export function useNotifications(): void {
  const { uid, data_key } = useAuth()
  const initialized = useRef(false)

  useEffect(() => {
    if (!uid || !data_key) {
      initialized.current = false
      return
    }
    if (initialized.current) return
    initialized.current = true

    function on_reminder(title: string, body: string) {
      show_notification(title, body)
    }

    // Register (or refresh) FCM token for this device
    void register_fcm_device(uid!)
    // Update lastActive
    void touch_device(uid!)
    // Check for any reminders that fired while app was closed
    void check_in_app_reminders(uid!, data_key!, on_reminder)
    // Schedule upcoming financial reminders and task nag reminders
    void schedule_financial_reminders(uid!, data_key!)
    void schedule_task_nag_reminders(uid!, data_key!)

    // Listen for push messages while the app is open
    const unsubscribe = setup_foreground_messaging(uid!, data_key!, on_reminder)

    // Poll for in-app reminders every 60 seconds
    const timer = setInterval(() => {
      void check_in_app_reminders(uid!, data_key!, on_reminder)
    }, 60_000)

    return () => {
      unsubscribe()
      clearInterval(timer)
    }
  }, [uid, data_key])
}

async function schedule_financial_reminders(uid: string, data_key: CryptoKey): Promise<void> {
  try {
    const [settings, loans, fds, rds, investments, insurances, bills, subscriptions] = await Promise.all([
      getSettings(),
      list_loans(),
      list_fds(),
      list_rds(),
      list_investments(),
      list_insurances(),
      list_bills(),
      list_subscriptions(),
    ])
    const reminders = build_financial_reminders(
      { loans, fds, rds, investments, insurances, bills, subscriptions },
      new Date(),
      settings.reminderHorizonDays,
      settings.reminderTime,
    )
    if (reminders.length > 0) {
      await schedule_reminder_jobs(uid, data_key, reminders)
    }
  } catch { /* non-fatal — reminder scheduling failure should not break the app */ }
}

async function schedule_task_nag_reminders(uid: string, data_key: CryptoKey): Promise<void> {
  try {
    const today     = new Date()
    const today_str = format(today, 'yyyy-MM-dd')
    const [settings, tasks] = await Promise.all([getSettings(), list_tasks()])
    const active = tasks.filter(t => t.active)
    const log_results = await Promise.all(active.map(t => get_task_log(t.id, today_str)))
    const done_ids = new Set(
      active.filter((_, i) => log_results[i]?.status === 'done').map(t => t.id)
    )
    const nags = build_task_carry_reminders(active, done_ids, settings.reminderTime, today)
    if (nags.length > 0) {
      await schedule_reminder_jobs(uid, data_key, nags)
    }
  } catch { /* non-fatal */ }
}
