import { initializeApp } from 'firebase/app'
import { getAuth } from 'firebase/auth'
import { getFirestore } from 'firebase/firestore'
import { getMessaging, type Messaging } from 'firebase/messaging'

export const firebase_config = {
  apiKey:            import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain:        import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId:         import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket:     import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId:             import.meta.env.VITE_FIREBASE_APP_ID,
}

const firebase_app = initializeApp(firebase_config)
export const remote_auth = getAuth(firebase_app)
export const remote_db = getFirestore(firebase_app)

// Lazy singleton — only available in browsers with service worker support
let _messaging: Messaging | null = null
export function get_messaging(): Messaging | null {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null
  if (!_messaging) _messaging = getMessaging(firebase_app)
  return _messaging
}
