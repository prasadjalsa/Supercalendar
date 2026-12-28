import { useEffect, useState } from 'react'
import { db } from '../lib/db'

export const LS_LAST_SYNCED = 'sc_last_synced_at'

export interface SyncStats {
  is_syncing:    boolean
  has_error:     boolean
  is_online:     boolean
  outbox_count:  number
  last_synced_at: string | null
}

// Subscribes to sync lifecycle events (dispatched by useOutboxSync) and polls
// the outbox count every 2 s. Safe to call from any page — does not start a
// second sync cycle.
export function useSyncStats(): SyncStats {
  const [is_syncing,     set_is_syncing]     = useState(false)
  const [has_error,      set_has_error]      = useState(false)
  const [outbox_count,   set_outbox_count]   = useState(0)
  const [last_synced_at, set_last_synced_at] = useState<string | null>(
    () => localStorage.getItem(LS_LAST_SYNCED),
  )
  const [is_online, set_is_online] = useState(navigator.onLine)

  useEffect(() => {
    function on_start() {
      set_is_syncing(true)
      set_has_error(false)
    }
    function on_end(e: Event) {
      const ce = e as CustomEvent<{ error: boolean }>
      set_is_syncing(false)
      set_has_error(ce.detail?.error ?? false)
      set_last_synced_at(localStorage.getItem(LS_LAST_SYNCED))
    }
    function refresh_outbox() {
      db.outbox.count().then(set_outbox_count).catch(() => undefined)
    }
    function on_online()  { set_is_online(true)  }
    function on_offline() { set_is_online(false) }

    window.addEventListener('sc:sync-start', on_start)
    window.addEventListener('sc:sync-end',   on_end)
    window.addEventListener('online',        on_online)
    window.addEventListener('offline',       on_offline)

    refresh_outbox()
    const timer = setInterval(refresh_outbox, 2000)

    return () => {
      window.removeEventListener('sc:sync-start', on_start)
      window.removeEventListener('sc:sync-end',   on_end)
      window.removeEventListener('online',        on_online)
      window.removeEventListener('offline',       on_offline)
      clearInterval(timer)
    }
  }, [])

  return { is_syncing, has_error, is_online, outbox_count, last_synced_at }
}
