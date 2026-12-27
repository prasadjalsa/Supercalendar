import { useState } from 'react'
import { request_notification_permission } from '../lib/notifications'

export function NotificationPrompt() {
  const [dismissed, setDismissed] = useState(false)

  if (dismissed) return null
  if (!('Notification' in window)) return null
  if (Notification.permission !== 'default') return null

  async function handleAllow() {
    await request_notification_permission()
    setDismissed(true)
  }

  return (
    <div className="mx-4 mt-3 p-3 bg-indigo-50 border border-indigo-200 rounded-xl flex items-start gap-3">
      <span className="text-xl mt-0.5">🔔</span>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-indigo-900">Enable reminders</p>
        <p className="text-xs text-indigo-700 mt-0.5">Get notified for events, bills and financial dates.</p>
      </div>
      <div className="flex gap-2 shrink-0">
        <button
          onClick={handleAllow}
          className="text-xs font-semibold text-white bg-indigo-600 px-3 py-1.5 rounded-lg"
        >
          Allow
        </button>
        <button
          onClick={() => setDismissed(true)}
          className="text-xs text-gray-500"
        >
          Later
        </button>
      </div>
    </div>
  )
}
