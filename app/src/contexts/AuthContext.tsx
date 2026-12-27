import { createContext, useContext, useState, useEffect, type ReactNode } from 'react'
import { onAuthStateChanged } from 'firebase/auth'
import { remote_auth } from '../lib/firebase'

interface AuthContextValue {
  uid: string | null
  data_key: CryptoKey | null
  loading: boolean
  set_data_key: (key: CryptoKey | null) => void
}

const AuthContext = createContext<AuthContextValue>({
  uid: null,
  data_key: null,
  loading: true,
  set_data_key: () => undefined,
})

export function AuthContextProvider({ children }: { children: ReactNode }) {
  const [uid, set_uid] = useState<string | null>(null)
  const [loading, set_loading] = useState(true)
  const [data_key, set_data_key] = useState<CryptoKey | null>(null)

  useEffect(() => {
    return onAuthStateChanged(remote_auth, (user) => {
      set_uid(user?.uid ?? null)
      set_loading(false)
      // Clear the in-memory key when Firebase signs the user out
      if (!user) set_data_key(null)
    })
  }, [])

  return (
    <AuthContext.Provider value={{ uid, data_key, loading, set_data_key }}>
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext)
}
