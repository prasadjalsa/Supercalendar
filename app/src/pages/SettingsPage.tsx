import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { getSettings, saveSettings } from '../lib/settings'
import type { AppSettings } from '../lib/types'

export function SettingsPage() {
  const navigate = useNavigate()
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    getSettings().then(setSettings)
  }, [])

  if (!settings) return <div className="p-4 text-sm text-gray-500">Loading…</div>

  async function handleChange(patch: Partial<AppSettings>) {
    const updated = { ...settings!, ...patch }
    setSettings(updated)
    await saveSettings(patch)
    setSaved(true)
    setTimeout(() => setSaved(false), 1500)
  }

  return (
    <div className="p-4 space-y-4">
      <div className="flex items-center gap-2 mb-2">
        <button onClick={() => navigate(-1)} className="p-1 -ml-1 text-gray-500">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path d="M15 18l-6-6 6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>
        <h1 className="text-xl font-semibold text-gray-900">Settings</h1>
        {saved && <span className="ml-auto text-xs text-green-600 font-medium">Saved</span>}
      </div>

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

      <Field label="Quiet hours">
        <div className="flex items-center gap-2">
          <input type="time" className="input flex-1" value={settings.quietHoursStart}
            onChange={e => handleChange({ quietHoursStart: e.target.value })} />
          <span className="text-gray-400 text-sm">to</span>
          <input type="time" className="input flex-1" value={settings.quietHoursEnd}
            onChange={e => handleChange({ quietHoursEnd: e.target.value })} />
        </div>
      </Field>

      <Field label="Backup reminder every N days">
        <input
          type="number" min={1} max={30} className="input"
          value={settings.backupReminderDays}
          onChange={e => handleChange({ backupReminderDays: Number(e.target.value) })}
        />
      </Field>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="bg-white rounded-xl border border-gray-100 p-3 space-y-1">
      <label className="text-xs font-medium text-gray-500">{label}</label>
      {children}
    </div>
  )
}
