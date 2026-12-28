import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { recover } from '../lib/auth'
import { useAuth } from '../contexts/AuthContext'

const USERNAME_RE = /^[a-z0-9_]{3,20}$/

export function RecoverPage() {
  const navigate = useNavigate()
  const { loading, set_data_key, set_display_name } = useAuth()

  const [username,     set_username]     = useState('')
  const [recovery_key, set_recovery_key] = useState('')
  const [new_password, set_new_password] = useState('')
  const [confirm,      set_confirm]      = useState('')
  const [error,        set_error]        = useState('')
  const [working,      set_working]      = useState(false)

  if (loading) return null

  async function handle_submit(e: React.FormEvent) {
    e.preventDefault()
    if (!USERNAME_RE.test(username)) {
      set_error('Username must be 3–20 characters: lowercase letters, numbers, or underscores.')
      return
    }
    if (new_password.length < 8) {
      set_error('New password must be at least 8 characters.')
      return
    }
    if (new_password !== confirm) {
      set_error('Passwords do not match.')
      return
    }
    set_working(true)
    set_error('')
    try {
      const result = await recover(username, recovery_key, new_password)
      set_data_key(result.data_key)
      set_display_name(result.name)
      navigate('/recovery-key', { state: { recovery_display: result.recovery_display }, replace: true })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'An unexpected error occurred.'
      if (msg.includes('Invalid recovery key')) {
        set_error('Invalid recovery key format. Check and try again.')
      } else if (msg.includes('not recognised')) {
        set_error('Recovery key not recognised. Make sure you entered it correctly.')
      } else {
        set_error(msg)
      }
      set_working(false)
    }
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex flex-col items-center justify-center p-6">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-1">Recover access</h1>
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-8 text-center max-w-xs">
        Enter your username, recovery key, and choose a new password. Works from any device.
      </p>

      <form onSubmit={handle_submit} className="w-full max-w-sm space-y-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Username</label>
          <input
            type="text"
            value={username}
            onChange={e => set_username(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ''))}
            className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm font-mono bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            placeholder="Your username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Recovery key</label>
          <input
            type="text"
            value={recovery_key}
            onChange={e => set_recovery_key(e.target.value)}
            className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm font-mono bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX"
            autoComplete="off"
            spellCheck={false}
            required
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">New password</label>
          <input
            type="password"
            value={new_password}
            onChange={e => set_new_password(e.target.value)}
            className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            placeholder="At least 8 characters"
            autoComplete="new-password"
            required
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Confirm new password</label>
          <input
            type="password"
            value={confirm}
            onChange={e => set_confirm(e.target.value)}
            className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            placeholder="Repeat your new password"
            autoComplete="new-password"
            required
          />
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <button
          type="submit"
          disabled={working}
          className="w-full bg-indigo-600 text-white rounded-lg py-2.5 text-sm font-medium disabled:opacity-50"
        >
          {working ? 'Recovering — this may take a few seconds…' : 'Recover account'}
        </button>
      </form>

      <p className="mt-6 text-sm text-gray-500 dark:text-gray-400">
        Remember your password?{' '}
        <Link to="/signin" className="text-indigo-600 dark:text-indigo-400 font-medium">Sign in</Link>
      </p>
    </div>
  )
}
