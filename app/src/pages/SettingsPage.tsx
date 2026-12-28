import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { getSettings, saveSettings } from '../lib/settings'
import {
  notification_permission,
  request_notification_permission,
  register_fcm_device,
  get_or_create_device_id,
} from '../lib/notifications'
import { useAuth } from '../contexts/AuthContext'
import type { AppSettings } from '../lib/types'

export function SettingsPage() {
  const navigate = useNavigate()
  const { uid } = useAuth()
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [saved, setSaved] = useState(false)
  const [perm, setPerm] = useState<NotificationPermission>(notification_permission())
  const [requesting, setRequesting] = useState(false)

  useEffect(() => {
    getSettings().then(setSettings)
  }, [])

  if (!settings) return (
    <div className="flex-1 flex items-center justify-center py-20">
      <div className="w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
    </div>
  )

  async function handleChange(patch: Partial<AppSettings>) {
    setSettings(s => s ? { ...s, ...patch } : s)
    await saveSettings(patch)
    setSaved(true)
    setTimeout(() => setSaved(false), 1500)
  }

  async function handle_enable_notifications() {
    setRequesting(true)
    const result = await request_notification_permission()
    setPerm(result)
    if (result === 'granted' && uid) {
      await register_fcm_device(uid)
      await saveSettings({ notificationsEnabled: true })
      setSettings(s => s ? { ...s, notificationsEnabled: true } : s)
    }
    setRequesting(false)
  }

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center gap-2 mb-2">
        <button onClick={() => navigate(-1)} className="p-1 -ml-1 text-gray-500 dark:text-gray-400">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path d="M15 18l-6-6 6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>
        <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Settings</h1>
        {saved && <span className="ml-auto text-xs text-green-600 font-medium">Saved</span>}
      </div>

      <Field label="Theme">
        <div className="flex gap-1 bg-gray-100 dark:bg-gray-700 rounded-xl p-1">
          {(['light', 'system', 'dark'] as const).map(t => (
            <button
              key={t}
              onClick={() => handleChange({ theme: t })}
              className={`flex-1 text-xs font-medium py-1.5 rounded-lg transition-colors capitalize
                ${settings.theme === t
                  ? 'bg-white dark:bg-gray-800 text-gray-900 dark:text-white shadow-sm'
                  : 'text-gray-500 dark:text-gray-400'}`}
            >
              {t === 'light' ? 'Light' : t === 'dark' ? 'Dark' : 'System'}
            </button>
          ))}
        </div>
      </Field>

      <Field label="Currency symbol">
        <input
          className="input"
          value={settings.currencySymbol}
          onChange={e => handleChange({ currencySymbol: e.target.value })}
        />
      </Field>

      <Field label="Week starts on">
        <select
          className="input"
          value={settings.weekStart}
          onChange={e => handleChange({ weekStart: Number(e.target.value) as 0 | 1 })}
        >
          <option value={1}>Monday</option>
          <option value={0}>Sunday</option>
        </select>
      </Field>

      <Field label="Country (for holidays)">
        <input
          className="input"
          value={settings.country}
          onChange={e => handleChange({ country: e.target.value.toUpperCase() })}
          maxLength={2}
        />
      </Field>

      <Field label="Timezone">
        <select
          className="input"
          value={settings.timezone}
          onChange={e => handleChange({ timezone: e.target.value })}
        >
          <option value="Asia/Kolkata">Asia/Kolkata (IST, +5:30)</option>
          <option value="Asia/Karachi">Asia/Karachi (PKT, +5:00)</option>
          <option value="Asia/Dhaka">Asia/Dhaka (BST, +6:00)</option>
          <option value="Asia/Dubai">Asia/Dubai (GST, +4:00)</option>
          <option value="Asia/Singapore">Asia/Singapore (SGT, +8:00)</option>
          <option value="Asia/Shanghai">Asia/Shanghai (CST, +8:00)</option>
          <option value="Asia/Tokyo">Asia/Tokyo (JST, +9:00)</option>
          <option value="Asia/Seoul">Asia/Seoul (KST, +9:00)</option>
          <option value="Australia/Sydney">Australia/Sydney (AEST, +10:00)</option>
          <option value="Pacific/Auckland">Pacific/Auckland (NZST, +12:00)</option>
          <option value="Africa/Nairobi">Africa/Nairobi (EAT, +3:00)</option>
          <option value="Europe/London">Europe/London (GMT/BST)</option>
          <option value="Europe/Paris">Europe/Paris (CET, +1:00)</option>
          <option value="Europe/Berlin">Europe/Berlin (CET, +1:00)</option>
          <option value="America/New_York">America/New_York (ET)</option>
          <option value="America/Chicago">America/Chicago (CT)</option>
          <option value="America/Denver">America/Denver (MT)</option>
          <option value="America/Los_Angeles">America/Los_Angeles (PT)</option>
          <option value="America/Sao_Paulo">America/Sao_Paulo (BRT, -3:00)</option>
          <option value="UTC">UTC (±0:00)</option>
        </select>
      </Field>

      <Field label="Backup reminder every N days">
        <input
          type="number" min={1} max={30} className="input"
          value={settings.backupReminderDays}
          onChange={e => handleChange({ backupReminderDays: Number(e.target.value) })}
        />
      </Field>

      {/* ── Push notifications ─────────────────────────────────────── */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700 p-3 space-y-2">
        <label className="text-xs font-medium text-gray-500 dark:text-gray-400">Push notifications</label>

        {perm === 'granted' && (
          <div className="flex items-center gap-2 text-sm text-green-700">
            <svg className="w-4 h-4 shrink-0" fill="currentColor" viewBox="0 0 20 20">
              <path fillRule="evenodd" d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.707-9.293a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z" clipRule="evenodd" />
            </svg>
            Enabled — device ID: {get_or_create_device_id().slice(0, 8)}…
          </div>
        )}

        {perm === 'denied' && (
          <p className="text-sm text-red-600">
            Notifications are blocked in your browser settings. Enable them there to allow reminders.
          </p>
        )}

        {perm === 'default' && (
          <button
            onClick={() => void handle_enable_notifications()}
            disabled={requesting}
            className="w-full py-2 px-4 bg-indigo-600 text-white rounded-lg text-sm font-medium disabled:opacity-50"
          >
            {requesting ? 'Requesting…' : 'Enable notifications'}
          </button>
        )}

        {perm === 'granted' && (
          <>
            <Field label="Quiet hours">
              <div className="flex items-center gap-2 mt-1">
                <label className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-300">
                  <input
                    type="checkbox"
                    checked={settings.quietHoursEnabled}
                    onChange={e => handleChange({ quietHoursEnabled: e.target.checked })}
                    className="accent-indigo-600"
                  />
                  Silence reminders during
                </label>
              </div>
              {settings.quietHoursEnabled && (
                <div className="flex items-center gap-2 mt-1">
                  <input type="time" className="input flex-1" value={settings.quietHoursStart}
                    onChange={e => handleChange({ quietHoursStart: e.target.value })} />
                  <span className="text-gray-400 dark:text-gray-500 text-sm">to</span>
                  <input type="time" className="input flex-1" value={settings.quietHoursEnd}
                    onChange={e => handleChange({ quietHoursEnd: e.target.value })} />
                </div>
              )}
            </Field>
            <Field label="Reminder scheduling window">
              <select
                className="input w-full mt-1"
                value={settings.reminderHorizonDays}
                onChange={e => handleChange({ reminderHorizonDays: parseInt(e.target.value) })}
              >
                <option value={7}>7 days ahead</option>
                <option value={14}>14 days ahead</option>
                <option value={30}>30 days ahead</option>
                <option value={60}>60 days ahead</option>
              </select>
            </Field>
            <Field label="Preferred reminder time">
              <input
                type="time"
                className="input w-full mt-1"
                value={settings.reminderTime}
                onChange={e => handleChange({ reminderTime: e.target.value })}
              />
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                Financial reminders (loans, bills, etc.) fire at this time
              </p>
            </Field>
            <Field label="Task nag time">
              <input
                type="time"
                className="input w-full mt-1"
                value={settings.taskNagTime}
                onChange={e => handleChange({ taskNagTime: e.target.value })}
              />
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">
                If a task isn't done by this time, you'll get a reminder
              </p>
            </Field>
          </>
        )}
      </div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700 p-3 space-y-1">
      <label className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</label>
      {children}
    </div>
  )
}
