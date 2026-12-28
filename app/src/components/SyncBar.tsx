import { useEffect, useState } from 'react'
import type { SyncStatus } from '../hooks/useOutboxSync'

export function SyncBar({ status }: { status: SyncStatus }) {
  const [is_online, set_is_online] = useState(navigator.onLine)

  useEffect(() => {
    const on  = () => set_is_online(true)
    const off = () => set_is_online(false)
    window.addEventListener('online',  on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online',  on)
      window.removeEventListener('offline', off)
    }
  }, [])

  if (!is_online) {
    return (
      <div className="text-center py-1 text-xs text-gray-500 dark:text-gray-400 bg-gray-100 dark:bg-gray-800">
        Offline — changes saved locally
      </div>
    )
  }

  if (status.has_error) {
    return (
      <div className="text-center py-1 text-xs text-red-500 bg-red-50">
        Sync error — will retry
      </div>
    )
  }

  if (status.is_syncing) {
    return (
      <div className="text-center py-1 text-xs text-indigo-500 bg-indigo-50">
        Syncing…
      </div>
    )
  }

  return null
}
