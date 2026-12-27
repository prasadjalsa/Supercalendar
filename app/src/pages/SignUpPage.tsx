import { useState, useEffect } from 'react'
import { Navigate, Link, useNavigate, useSearchParams } from 'react-router-dom'
import { sign_up, has_local_account, check_app_claimed } from '../lib/auth'
import { useAuth } from '../contexts/AuthContext'

export function SignUpPage() {
  const navigate = useNavigate()
  const [search_params] = useSearchParams()
  const { uid, data_key, loading, set_data_key, set_display_name } = useAuth()

  const [name, set_name] = useState('')
  const [password, set_password] = useState('')
  const [confirm, set_confirm] = useState('')
  const [invite_code, set_invite_code] = useState(search_params.get('invite') ?? '')
  const [claimed, set_claimed] = useState<boolean | null>(null)
  const [error, set_error] = useState('')
  const [working, set_working] = useState(false)

  useEffect(() => {
    check_app_claimed().then(set_claimed).catch(() => set_claimed(false))
  }, [])

  if (loading) return null
  if (uid && data_key) return <Navigate to="/" replace />
  if (has_local_account()) return <Navigate to="/signin" replace />

  async function handle_submit(e: React.FormEvent) {
    e.preventDefault()
    if (name.trim().length < 2) {
      set_error('Name must be at least 2 characters.')
      return
    }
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
      const result = await sign_up(password, name.trim(), invite_code || undefined)
      set_data_key(result.data_key)
      set_display_name(name.trim())
      navigate('/recovery-key', { state: { recovery_display: result.recovery_display }, replace: true })
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'An unexpected error occurred.'
      if (msg === 'INVITE_REQUIRED')     set_error('An invite code is required to join.')
      else if (msg === 'INVITE_INVALID') set_error('Invite code not found. Check and try again.')
      else if (msg === 'INVITE_USED')    set_error('This invite code has already been used.')
      else if (msg === 'INVITE_EXPIRED') set_error('This invite link has expired. Ask the admin for a new one.')
      else set_error(msg)
      set_working(false)
    }
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col items-center justify-center p-6">
      <h1 className="text-2xl font-bold text-gray-900 mb-1">Set up SuperCalendar</h1>
      <p className="text-sm text-gray-500 mb-8 text-center max-w-xs">
        Your data stays encrypted on this device.
      </p>

      <form onSubmit={handle_submit} className="w-full max-w-sm space-y-4">
        {claimed && (
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Invite code</label>
            <input
              type="text"
              value={invite_code}
              onChange={e => set_invite_code(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm font-mono uppercase focus:outline-none focus:ring-2 focus:ring-indigo-500"
              placeholder="XXXXXXXX"
              autoComplete="off"
              spellCheck={false}
              required
            />
          </div>
        )}

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Your name</label>
          <input
            type="text"
            value={name}
            onChange={e => set_name(e.target.value)}
            className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
            placeholder="e.g. Alice"
            autoComplete="name"
            required
          />
        </div>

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
          disabled={working || claimed === null}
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
