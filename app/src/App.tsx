import { BrowserRouter, Routes, Route } from 'react-router-dom'
import { BottomNav } from './components/BottomNav'
import { CalendarPage } from './pages/CalendarPage'
import { TasksPage } from './pages/TasksPage'
import { MoneyPage } from './pages/MoneyPage'
import { ReportsPage } from './pages/ReportsPage'
import { ProfilePage } from './pages/ProfilePage'
import { SettingsPage } from './pages/SettingsPage'
import { RecycleBinPage } from './pages/RecycleBinPage'

export default function App() {
  return (
    <BrowserRouter>
      <div className="flex flex-col min-h-screen bg-gray-50">
        <main className="flex-1 overflow-y-auto pb-20">
          <Routes>
            <Route path="/"               element={<CalendarPage />} />
            <Route path="/tasks"          element={<TasksPage />} />
            <Route path="/money"          element={<MoneyPage />} />
            <Route path="/reports"        element={<ReportsPage />} />
            <Route path="/profile"        element={<ProfilePage />} />
            <Route path="/profile/settings"    element={<SettingsPage />} />
            <Route path="/profile/recycle-bin" element={<RecycleBinPage />} />
          </Routes>
        </main>
        <BottomNav />
      </div>
    </BrowserRouter>
  )
}
