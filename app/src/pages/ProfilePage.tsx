import { useState } from 'react'
import { Link } from 'react-router-dom'
import { downloadBackup } from '../lib/backup'
import { loadDemoData } from '../lib/demo'

export function ProfilePage() {
  const [demoLoading, setDemoLoading] = useState(false)
  const [demoMsg, setDemoMsg] = useState('')

  async function handleDemo() {
    setDemoLoading(true)
    setDemoMsg('')
    try {
      await loadDemoData()
      setDemoMsg('Demo data loaded! Browse the app to see it.')
    } catch (e) {
      setDemoMsg('Error loading demo data.')
      console.error(e)
    } finally {
      setDemoLoading(false)
    }
  }

  return (
    <div className="p-4 space-y-4">
      <h1 className="text-xl font-semibold text-gray-900">Profile</h1>

      <Section title="Account">
        <p className="text-sm text-gray-500">Login and sync built in Phase 1B.</p>
      </Section>

      <Section title="Finance profile">
        <p className="text-sm text-gray-500">Accounts, loans, FDs, RDs built in Phase 3.</p>
      </Section>

      <Section title="Data">
        <button
          onClick={() => downloadBackup()}
          className="w-full text-left text-sm text-gray-700 py-2 border-b border-gray-100 last:border-0"
        >
          Export backup (JSON)
        </button>
        <Link
          to="/profile/settings"
          className="block text-sm text-gray-700 py-2 border-b border-gray-100"
        >
          Settings
        </Link>
        <Link
          to="/profile/recycle-bin"
          className="block text-sm text-gray-700 py-2"
        >
          Recycle bin
        </Link>
      </Section>

      <Section title="Demo">
        <button
          onClick={handleDemo}
          disabled={demoLoading}
          className="w-full text-sm font-medium text-indigo-600 py-2 disabled:opacity-50"
        >
          {demoLoading ? 'Loading…' : 'Load demo data'}
        </button>
        {demoMsg && <p className="text-xs text-gray-500 mt-1">{demoMsg}</p>}
      </Section>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden">
      <h2 className="text-xs font-semibold text-gray-400 uppercase tracking-wide px-4 pt-3 pb-1">
        {title}
      </h2>
      <div className="px-4 pb-3">{children}</div>
    </div>
  )
}
