import { useState } from 'react'
import { Navigate, Link, useNavigate } from 'react-router-dom'
import { sign_in, get_local_username } from '../lib/auth'
import { useAuth } from '../contexts/AuthContext'

export function SignInPage() {
  const navigate = useNavigate()
  const { uid, data_key, loading, set_data_key, set_display_name } = useAuth()

  const [username, set_username] = useState(get_local_username() ?? '')
  const [password, set_password] = useState('')
  const [error,    set_error]    = useState('')
  const [working,  set_working]  = useState(false)

  if (loading) return null
  if (uid && data_key) return <Navigate to="/" replace />

  async function handle_submit(e: React.FormEvent) {
    e.preventDefault()
    set_working(true)
    set_error('')
    try {
      const result = await sign_in(username.trim(), password)
      set_data_key(result.data_key)
      set_display_name(result.name)
      navigate('/', { replace: true })
    } catch (err: unknown) {
      const code = (err as { code?: string }).code
      const msg  = err instanceof Error ? err.message : 'An unexpected error occurred.'
      if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        set_error('Incorrect username or password.')
      } else if (msg === 'USERNAME_NOT_FOUND') {
        set_error('No account found for this username. New here? Create an account below.')
      } else {
        set_error(msg)
      }
      set_working(false)
    }
  }

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex flex-col items-center justify-center p-6">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-1">Welcome back</h1>
      <p className="text-sm text-gray-500 dark:text-gray-400 mb-8">Enter your username and password to unlock your data.</p>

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
            autoFocus={!username}
            required
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Password</label>
          <input
            type="password"
            value={password}
            onChange={e => set_password(e.target.value)}
            className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm bg-white dark:bg-gray-800 text-gray-900 dark:text-white placeholder-gray-400 dark:placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            placeholder="Your password"
            autoComplete="current-password"
            autoFocus={!!username}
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

      <p className="mt-6 text-sm text-gray-500 dark:text-gray-400">
        Forgot your password?{' '}
        <Link to="/recover" className="text-indigo-600 dark:text-indigo-400 font-medium">Recover with recovery key</Link>
      </p>
      <p className="mt-3 text-sm text-gray-500 dark:text-gray-400">
        New here?{' '}
        <Link to="/signup" className="text-indigo-600 dark:text-indigo-400 font-medium">Create an account</Link>
      </p>
    </div>
  )
}
