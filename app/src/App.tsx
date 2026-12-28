import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { BottomNav } from './components/BottomNav'
import { SyncBar } from './components/SyncBar'
import { CalendarPage } from './pages/CalendarPage'
import { TasksPage } from './pages/TasksPage'
import { MoneyPage } from './pages/MoneyPage'
import { ReportsPage } from './pages/ReportsPage'
import { ProfilePage } from './pages/ProfilePage'
import { FinanceProfilePage } from './pages/FinanceProfilePage'
import { HelpPage } from './pages/HelpPage'
import { SettingsPage } from './pages/SettingsPage'
import { RecycleBinPage } from './pages/RecycleBinPage'
import { SignUpPage } from './pages/SignUpPage'
import { SignInPage } from './pages/SignInPage'
import { RecoveryKeyPage } from './pages/RecoveryKeyPage'
import { RecoverPage } from './pages/RecoverPage'
import { useAuth } from './contexts/AuthContext'
import { useOutboxSync } from './hooks/useOutboxSync'
import { useNotifications } from './hooks/useNotifications'
import { useBillingReminders } from './hooks/useBillingReminders'
import { useTheme } from './hooks/useTheme'
import { IosInstallPrompt } from './components/IosInstallPrompt'
import { BillingReminderBanner } from './components/BillingReminderBanner'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/signup"       element={<SignUpPage />} />
        <Route path="/signin"       element={<SignInPage />} />
        <Route path="/recover"      element={<RecoverPage />} />
        <Route path="/recovery-key" element={<RecoveryKeyPage />} />
        <Route path="/*"            element={<ProtectedApp />} />
      </Routes>
    </BrowserRouter>
  )
}

function ProtectedApp() {
  const { uid, data_key, loading } = useAuth()
  const sync_status = useOutboxSync()
  const { reminders, dismiss } = useBillingReminders()
  useNotifications()
  useTheme()

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (!uid || !data_key) {
    return <Navigate to="/signin" replace />
  }

  return (
    <div className="flex flex-col min-h-screen bg-gray-50 dark:bg-gray-900">
      <SyncBar status={sync_status} />
      <BillingReminderBanner reminders={reminders} onDismiss={dismiss} />
      <main className="flex-1 overflow-y-auto pb-20">
        <Routes>
          <Route path="/"                    element={<CalendarPage />} />
          <Route path="/tasks"               element={<TasksPage />} />
          <Route path="/money"               element={<MoneyPage />} />
          <Route path="/transactions"        element={<Navigate to="/money" replace />} />
          <Route path="/reports"             element={<ReportsPage />} />
          <Route path="/profile"             element={<ProfilePage />} />
          <Route path="/profile/finance"     element={<FinanceProfilePage />} />
          <Route path="/profile/help"        element={<HelpPage />} />
          <Route path="/profile/settings"    element={<SettingsPage />} />
          <Route path="/profile/recycle-bin" element={<RecycleBinPage />} />
        </Routes>
      </main>
      <BottomNav />
      <IosInstallPrompt />
    </div>
  )
}
