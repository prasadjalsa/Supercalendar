import { useState } from 'react'
import { Navigate, Link, useNavigate } from 'react-router-dom'
import { sign_up, has_local_account } from '../lib/auth'
import { useAuth } from '../contexts/AuthContext'

export function SignUpPage() {
  const navigate = useNavigate()
  const { uid, data_key, loading, set_data_key } = useAuth()
  const [password, set_password] = useState('')
  const [confirm, set_confirm] = useState('')
  const [error, set_error] = useState('')
  const [working, set_working] = useState(false)

  if (loading) return null
  if (uid && data_key) return <Navigate to="/" replace />
  if (has_local_account()) return <Navigate to="/signin" replace />

  async function handle_submit(e: React.FormEvent) {
    e.preventDefault()
    if (password.length < 8) {
      set_error('Password must be at least 8 characters.')
      return
    }
    if (password !== confirm) {
      set_error('Passwords do not match.')
      return
    }
    set_working(true)
    set_error('')
    try {
      const result = await sign_up(password)
      set_data_key(result.data_key)
      navigate('/recovery-key', { state: { recovery_display: result.recovery_display }, replace: true })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'An unexpected error occurred.'
      set_error(msg === 'APP_CLAIMED' ? 'This app instance is already set up on another account.' : msg)
      set_working(false)
    }
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-6">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Set up SuperCalendar</h1>
      <p className="text-sm text-gray-500 mb-8 text-center max-w-xs">
        Create a password to protect your data. It never leaves this device.
      </p>

      <form onSubmit={handle_submit} className="w-full max-w-sm space-y-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Password</label>
          <input
            type="password"
            value={password}
            onChange={e => set_password(e.target.value)}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            placeholder="At least 8 characters"
            autoComplete="new-password"
            required
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Confirm password</label>
          <input
            type="password"
            value={confirm}
            onChange={e => set_confirm(e.target.value)}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            placeholder="Repeat your password"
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
          {working ? 'Setting up — this may take a few seconds…' : 'Create account'}
        </button>
      </form>

      <p className="mt-6 text-sm text-gray-500">
        Already set up?{' '}
        <Link to="/signin" className="text-indigo-600 font-medium">Sign in</Link>
      </p>
    </div>
  )
}
