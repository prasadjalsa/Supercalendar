/// <reference lib="webworker" />
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching'
import { clientsClaim } from 'workbox-core'
import { initializeApp } from 'firebase/app'
import { getMessaging, onBackgroundMessage } from 'firebase/messaging/sw'

// vite-plugin-pwa injects the precache manifest here at build time
declare let self: ServiceWorkerGlobalScope & { __WB_MANIFEST: unknown[] }

// Take control immediately when a new SW version installs, so users see the
// latest app bundle without needing to close all tabs first.
self.skipWaiting()
clientsClaim()

precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()

// Firebase config is inlined at build time by Vite (import.meta.env replacement)
const firebase_app = initializeApp({
  apiKey:            import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain:        import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId:         import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket:     import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId:             import.meta.env.VITE_FIREBASE_APP_ID,
})

const messaging = getMessaging(firebase_app)

// Background push: cannot decrypt without the data key, so show a generic alert.
// When the user opens the app, check_in_app_reminders() shows full content.
onBackgroundMessage(messaging, () => {
  void self.registration.showNotification('SuperCalendar', {
    body: 'You have a reminder — open the app to view it.',
    icon: '/icon.svg',
    badge: '/icon.svg',
    tag: 'supercal-reminder',
  })
})
