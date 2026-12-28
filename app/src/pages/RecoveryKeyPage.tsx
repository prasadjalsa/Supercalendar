import { Navigate, useLocation, useNavigate } from 'react-router-dom'

export function RecoveryKeyPage() {
  const location = useLocation()
  const navigate = useNavigate()
  const recovery_display = (location.state as { recovery_display?: string } | null)?.recovery_display

  // Only show this page when navigated to from sign-up or recover
  if (!recovery_display) return <Navigate to="/" replace />

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">Save your recovery key</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
            This key is shown only once. If you forget your password, you'll need it to regain access.
          </p>
        </div>

        <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-5 mb-6">
          <p className="font-mono text-center text-sm font-semibold tracking-widest text-gray-800 dark:text-gray-100 break-all leading-7">
            {recovery_display}
          </p>
        </div>

        <div className="bg-amber-50 dark:bg-amber-900/30 border border-amber-200 dark:border-amber-700 rounded-lg p-4 mb-6 text-sm text-amber-800 dark:text-amber-200">
          <strong>Write it down or store it in a password manager.</strong> There is no way to recover it.
        </div>

        <button
          onClick={() => navigate('/', { replace: true })}
          className="w-full bg-indigo-600 text-white rounded-lg py-2.5 text-sm font-medium"
        >
          I've saved my recovery key
        </button>
      </div>
    </div>
  )
}
