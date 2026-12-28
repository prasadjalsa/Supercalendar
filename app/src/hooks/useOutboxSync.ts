import { useEffect, useRef, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { flush_outbox, pull_new_batches, listen_for_head_changes } from '../lib/sync'
import { LS_LAST_SYNCED } from './useSyncStats'

const SYNC_INTERVAL_MS = 10_000

// Custom event dispatched on window whenever a pull applies remote changes.
// Pages listen via useSyncRefresh() to reload their data automatically.
export const SC_SYNC_EVENT = 'sc:synced'

export interface SyncStatus {
  is_syncing: boolean
  has_error: boolean
}

// Runs the outbox flush + pull cycle while the user is authenticated.
// Triggers immediately on login, every 10 seconds, on visibility restore,
// and whenever the head document signals a push from another device.
export function useOutboxSync(): SyncStatus {
  const { uid, data_key } = useAuth()
  const is_running = useRef(false)
  const [is_syncing, set_is_syncing] = useState(false)
  const [has_error,  set_has_error]  = useState(false)

  useEffect(() => {
    if (!uid || !data_key) return

    const current_uid = uid
    const current_key = data_key

    async function run() {
      if (is_running.current) return
      is_running.current = true
      set_is_syncing(true)
      set_has_error(false)
      window.dispatchEvent(new CustomEvent('sc:sync-start'))
      let sync_ok = true
      try {
        await flush_outbox(current_uid, current_key)
        const applied = await pull_new_batches(current_uid, current_key)
        if (applied > 0) {
          window.dispatchEvent(new CustomEvent(SC_SYNC_EVENT))
        }
        localStorage.setItem(LS_LAST_SYNCED, new Date().toISOString())
      } catch {
        sync_ok = false
        set_has_error(true)
      } finally {
        window.dispatchEvent(new CustomEvent('sc:sync-end', { detail: { error: !sync_ok } }))
        is_running.current = false
        set_is_syncing(false)
      }
    }

    void run()

    const timer = setInterval(() => void run(), SYNC_INTERVAL_MS)

    function on_visibility() {
      if (document.visibilityState === 'visible') void run()
    }
    document.addEventListener('visibilitychange', on_visibility)

    // Re-sync immediately when another device pushes a batch
    const unsub = listen_for_head_changes(current_uid, () => void run())

    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', on_visibility)
      unsub()
    }
  }, [uid, data_key])

  return { is_syncing, has_error }
}
