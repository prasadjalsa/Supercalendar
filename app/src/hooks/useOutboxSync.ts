import { useEffect, useRef } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { flush_outbox } from '../lib/sync'

const SYNC_INTERVAL_MS = 10_000

// Runs the outbox sync worker while the user is authenticated.
// Triggers on a 10-second interval and whenever the page becomes visible.
export function useOutboxSync(): void {
  const { uid, data_key } = useAuth()
  const is_running = useRef(false)

  useEffect(() => {
    if (!uid || !data_key) return

    async function run() {
      if (is_running.current) return
      is_running.current = true
      try {
        await flush_outbox(uid!, data_key!)
      } catch {
        // Network errors are handled inside flush_outbox per-item; ignore top-level
      } finally {
        is_running.current = false
      }
    }

    run()

    const timer = setInterval(run, SYNC_INTERVAL_MS)

    function on_visibility() {
      if (document.visibilityState === 'visible') run()
    }
    document.addEventListener('visibilitychange', on_visibility)

    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', on_visibility)
    }
  }, [uid, data_key])
}
