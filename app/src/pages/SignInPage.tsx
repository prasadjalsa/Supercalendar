import { useState } from 'react'
import { Navigate, Link, useNavigate } from 'react-router-dom'
import { sign_in, has_local_account, get_local_name } from '../lib/auth'
import { useAuth } from '../contexts/AuthContext'

export function SignInPage() {
  const navigate = useNavigate()
  const { uid, data_key, loading, set_data_key, set_display_name } = useAuth()
  const [password, set_password] = useState('')
  const [error, set_error] = useState('')
  const [working, set_working] = useState(false)

  if (loading) return null
  if (uid && data_key) return <Navigate to="/" replace />
  if (!has_local_account()) return <Navigate to="/signup" replace />

  const local_name = get_local_name()

  async function handle_submit(e: React.FormEvent) {
    e.preventDefault()
    set_working(true)
    set_error('')
    try {
      const result = await sign_in(password)
      set_data_key(result.data_key)
      set_display_name(result.name)
      navigate('/', { replace: true })
    } catch (err: unknown) {
      const code = (err as { code?: string }).code
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        set_error('Incorrect password.')
      } else {
        set_error(err instanceof Error ? err.message : 'An unexpected error occurred.')
      }
      set_working(false)
    }
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-6">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">
        {local_name ? `Welcome back, ${local_name}` : 'Welcome back'}
      </h1>
      <p className="text-sm text-gray-500 mb-8">Enter your password to unlock your data.</p>

      <form onSubmit={handle_submit} className="w-full max-w-sm space-y-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Password</label>
          <input
            type="password"
            value={password}
            onChange={e => set_password(e.target.value)}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            placeholder="Your password"
            autoComplete="current-password"
            autoFocus
            required
          />
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <button
          type="submit"
          disabled={working}
          className="w-full bg-indigo-600 text-white rounded-lg py-2.5 text-sm font-medium disabled:opacity-50"
        >
          {working ? 'Signing in — this may take a few seconds…' : 'Sign in'}
        </button>
      </form>

      <p className="mt-6 text-sm text-gray-500">
        Forgot your password?{' '}
        <Link to="/recover" className="text-indigo-600 font-medium">Recover with recovery key</Link>
      </p>
    </div>
  )
}
