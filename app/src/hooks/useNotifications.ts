import { useEffect, useRef } from 'react'
import { useAuth } from '../contexts/AuthContext'
import {
  register_fcm_device,
  touch_device,
  check_in_app_reminders,
  setup_foreground_messaging,
  show_notification,
} from '../lib/notifications'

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
