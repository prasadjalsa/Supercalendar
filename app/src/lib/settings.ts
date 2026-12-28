import { db } from './db'
import type { AppSettings } from './types'

const SETTINGS_KEY = 'app_settings'

export const DEFAULT_SETTINGS: AppSettings = {
  currency: 'INR',
  currencySymbol: '₹',
  weekStart: 1,                       // Monday
  dateFormat: 'dd/MM/yyyy',
  country: 'IN',
  timezone: 'Asia/Kolkata',
  theme: 'system',
  quietHoursEnabled: false,
  quietHoursStart: '22:00',
  quietHoursEnd: '07:00',
  backupReminderDays: 7,
  lastBackupAt: null,
  setupWizardDone: false,
  notificationsEnabled: false,
  defaultReminderOffsets: [1440, 480], // 24 h before and 8 h (morning of)
  reminderHorizonDays: 30,
  reminderTime: '09:00',
  taskNagTime:  '22:00',
}

export async function getSettings(): Promise<AppSettings> {
  const row = await db.settings.get(SETTINGS_KEY)
  if (!row) return { ...DEFAULT_SETTINGS }
  return { ...DEFAULT_SETTINGS, ...(row.value as Partial<AppSettings>) }
}

export async function saveSettings(patch: Partial<AppSettings>): Promise<void> {
  const current = await getSettings()
  await db.settings.put({ key: SETTINGS_KEY, value: { ...current, ...patch } })
}

// Mark backup done right now
export async function markBackupDone(): Promise<void> {
  await saveSettings({ lastBackupAt: new Date().toISOString() })
}

// Returns true if a backup reminder should be shown
export async function shouldShowBackupReminder(): Promise<boolean> {
  const s = await getSettings()
  if (!s.lastBackupAt) return true
  const days = (Date.now() - new Date(s.lastBackupAt).getTime()) / 86_400_000
  return days >= s.backupReminderDays
}

// ── Currency formatting ───────────────────────────────────────────────────────

export function fmt_currency(amount: number, symbol: string, locale = 'en-IN'): string {
  return `${symbol}${Math.abs(amount).toLocaleString(locale, { maximumFractionDigits: 0 })}`
}

export function fmt_currency_compact(amount: number, symbol: string, locale = 'en-IN'): string {
  if (Math.abs(amount) >= 100_000) return `${symbol}${(amount / 100_000).toFixed(1)}L`
  if (Math.abs(amount) >= 1_000)   return `${symbol}${(amount / 1_000).toFixed(1)}K`
  return fmt_currency(amount, symbol, locale)
}

// ── Time formatting ───────────────────────────────────────────────────────────

export function time_ago(iso: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000)
  if (mins < 1)  return 'just now'
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24)  return `${hrs}h ago`
  return `${Math.floor(hrs / 24)}d ago`
}
