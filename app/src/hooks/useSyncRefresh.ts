import { useEffect, useState } from 'react'
import { SC_SYNC_EVENT } from './useOutboxSync'

// Returns a counter that increments whenever a pull applies remote data.
// Add the returned value to useEffect/useCallback deps to auto-refresh on sync.
export function useSyncRefresh(): number {
  const [key, set_key] = useState(0)

  useEffect(() => {
    function bump() { set_key(k => k + 1) }
    window.addEventListener(SC_SYNC_EVENT, bump)
    return () => window.removeEventListener(SC_SYNC_EVENT, bump)
  }, [])

  return key
}
