import { useState, useEffect } from 'react'
import { useSyncStats } from '../hooks/useSyncStats'

function time_ago(iso: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000)
  if (mins < 1)  return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24)  return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}

export function SyncIndicator() {
  const { is_syncing, has_error, is_online, last_synced_at } = useSyncStats()

  // Re-render every 30 s so "Xm ago" stays current
  const [, set_tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => set_tick(t => t + 1), 30_000)
    return () => clearInterval(timer)
  }, [])

  if (!is_online) {
    return (
      <span className="flex items-center gap-1 text-xs text-gray-400 dark:text-gray-500">
        <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path d="M1 1l22 22M16.72 11.06A10.94 10.94 0 0119 12.55M5 12.55a10.94 10.94 0 015.17-2.39M10.71 5.05A16 16 0 0122.56 9M1.42 9a15.91 15.91 0 014.7-2.88M8.53 16.11a6 6 0 016.95 0M12 20h.01"
            strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        Offline
      </span>
    )
  }

  if (is_syncing) {
    return (
      <span className="flex items-center gap-1 text-xs text-indigo-500 dark:text-indigo-400">
        <svg className="w-3.5 h-3.5 shrink-0 animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        Syncing
      </span>
    )
  }

  if (has_error) {
    return (
      <span className="flex items-center gap-1 text-xs text-red-500 dark:text-red-400">
        <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
            strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        Sync error
      </span>
    )
  }

  return (
    <span className="flex items-center gap-1 text-xs text-gray-400 dark:text-gray-500">
      <svg className="w-3.5 h-3.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
      </svg>
      {last_synced_at ? time_ago(last_synced_at) : '—'}
    </span>
  )
}
