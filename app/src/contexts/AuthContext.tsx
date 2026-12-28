import { createContext, useContext, useState, useEffect, type ReactNode } from 'react'
import { onAuthStateChanged } from 'firebase/auth'
import { remote_auth } from '../lib/firebase'
import { load_session_key } from '../lib/auth'
import { register_device_minimal } from '../lib/notifications'

interface AuthContextValue {
  uid: string | null
  data_key: CryptoKey | null
  display_name: string | null
  loading: boolean
  set_data_key: (key: CryptoKey | null) => void
  set_display_name: (name: string | null) => void
}

const AuthContext = createContext<AuthContextValue>({
  uid: null,
  data_key: null,
  display_name: null,
  loading: true,
  set_data_key: () => undefined,
  set_display_name: () => undefined,
})

export function AuthContextProvider({ children }: { children: ReactNode }) {
  const [uid, set_uid] = useState<string | null>(null)
  const [loading, set_loading] = useState(true)
  const [data_key, set_data_key] = useState<CryptoKey | null>(null)
  const [display_name, set_display_name] = useState<string | null>(null)

  useEffect(() => {
    return onAuthStateChanged(remote_auth, async (user) => {
      if (user) {
        set_uid(user.uid)
        // Try to restore the data_key from IndexedDB (no password needed)
        const stored_key = await load_session_key(user.uid)
        if (stored_key) {
          set_data_key(stored_key)
          set_display_name(localStorage.getItem('sc_display_name'))
        }
        // Register this device so it appears in the devices list (best-effort)
        register_device_minimal(user.uid).catch(() => {})
        // If no stored key, data_key stays null → ProtectedApp redirects to SignIn
      } else {
        set_uid(null)
        set_data_key(null)
        set_display_name(null)
      }
      set_loading(false)
    })
  }, [])

  return (
    <AuthContext.Provider value={{ uid, data_key, display_name, loading, set_data_key, set_display_name }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext)
}
