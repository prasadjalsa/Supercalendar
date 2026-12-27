import { useState } from 'react'
import { should_show_ios_install_prompt } from '../lib/notifications'

const LS_DISMISSED = 'sc_ios_prompt_dismissed'

export function IosInstallPrompt() {
  const [visible, setVisible] = useState(
    () => should_show_ios_install_prompt() && !localStorage.getItem(LS_DISMISSED)
  )

  if (!visible) return null

  function dismiss() {
    localStorage.setItem(LS_DISMISSED, '1')
    setVisible(false)
  }

  return (
    <div className="fixed bottom-20 left-4 right-4 z-50 bg-indigo-700 text-white rounded-xl p-4 shadow-xl">
      <div className="flex items-start gap-3">
        <div className="shrink-0 mt-0.5">
          <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
            <path d="M10 2a8 8 0 100 16A8 8 0 0010 2zm1 11H9v-2h2v2zm0-4H9V7h2v2z" />
          </svg>
        </div>
        <div className="flex-1 text-sm">
          <p className="font-semibold mb-0.5">Add to Home Screen</p>
          <p className="text-indigo-200 text-xs leading-snug">
            Tap the share icon <span className="font-bold">⎙</span> then "Add to Home Screen"
            to install SuperCalendar and enable push notifications.
          </p>
        </div>
        <button
          onClick={dismiss}
          className="shrink-0 text-indigo-300 hover:text-white p-1 -m-1"
          aria-label="Dismiss"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path d="M6 18L18 6M6 6l12 12" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>
      </div>
    </div>
  )
}
