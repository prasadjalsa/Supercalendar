export async function requestNotificationPermission(): Promise<NotificationPermission> {
  if (!('Notification' in window)) return 'denied'
  if (Notification.permission !== 'default') return Notification.permission
  return Notification.requestPermission()
}

export function notificationPermission(): NotificationPermission {
  if (!('Notification' in window)) return 'denied'
  return Notification.permission
}

export function showNotification(title: string, body: string): void {
  if (Notification.permission === 'granted') {
    new Notification(title, { body, icon: '/icon.svg', badge: '/icon.svg' })
  }
}

// Called on app open — checks if any in-app reminders are due right now.
// Full reminder logic added in Phase 2 / 1D; this is the placeholder hook.
export function startInAppReminderCheck(_onDue: (title: string, body: string) => void): () => void {
  // Phase 1D wires this up to the ReminderJob table.
  return () => { /* teardown */ }
}
