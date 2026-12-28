import { useState } from 'react'
import { newRecord } from '../lib/db'
import { save_insurance } from '../lib/money'
import { useSettings } from '../hooks/useSettings'
import type { Insurance, InsuranceFrequency } from '../lib/types'

interface InsuranceFormProps {
  initial?: Insurance | null
  onSave: () => void
  onClose: () => void
  onDelete?: () => Promise<void>
}

const INS_TYPES = ['health', 'life', 'vehicle', 'other']
const FREQ_LABELS: Record<InsuranceFrequency, string> = {
  monthly: 'Monthly', quarterly: 'Quarterly', half_yearly: 'Half-yearly', annual: 'Annual',
}

export function InsuranceForm({ initial, onSave, onClose, onDelete }: InsuranceFormProps) {
  const is_edit = !!initial
  const settings = useSettings()

  const [name,          set_name]          = useState(initial?.name ?? '')
  const [provider,      set_provider]      = useState(initial?.provider ?? '')
  const [ins_type,      set_ins_type]      = useState(initial?.insType ?? 'health')
  const [premium,       set_premium]       = useState(initial?.premium ?? '')
  const [frequency,     set_frequency]     = useState<InsuranceFrequency>(initial?.frequency ?? 'annual')
  const [next_due_date, set_next_due_date] = useState(initial?.nextDueDate ?? '')
  const [coverage,      set_coverage]      = useState(initial?.coverage ?? '')

  const [error,          set_error]          = useState('')
  const [saving,         set_saving]         = useState(false)
  const [deleting,       set_deleting]       = useState(false)
  const [confirm_delete, set_confirm_delete] = useState(false)
  const [notify_days_before, set_notify_days_before] = useState<number | null>(initial?.notifyDaysBefore ?? null)

  async function handle_save() {
    if (!name.trim()) { set_error('Name is required.'); return }
    const amt = parseFloat(premium)
    if (!amt || amt <= 0) { set_error('Enter a valid premium amount.'); return }
    if (!next_due_date) { set_error('Next due date is required.'); return }
    set_error('')
    set_saving(true)
    try {
      type Fields = Omit<Insurance, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'schemaVersion'>
      const fields: Fields = {
        name:           name.trim(),
        provider:       provider.trim(),
        insType:        ins_type,
        premium:        String(amt),
        frequency,
        nextDueDate:    next_due_date,
        coverage:       coverage.trim(),
        policyDocument: initial?.policyDocument ?? null,
        notifyDaysBefore: notify_days_before,
      }
      const record: Insurance = initial
        ? { ...initial, ...fields, updatedAt: new Date().toISOString() }
        : newRecord<Insurance>(fields)
      await save_insurance(record)
      onSave()
    } catch (e) {
      set_error(e instanceof Error ? e.message : 'Failed to save.')
      set_saving(false)
    }
  }

  async function handle_delete() {
    if (!confirm_delete) { set_confirm_delete(true); return }
    set_deleting(true)
    try { await onDelete!() } finally { set_deleting(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-gray-900">
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-700">
        <button onClick={onClose} className="text-sm text-gray-500 dark:text-gray-400 font-medium">Cancel</button>
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">
          {is_edit ? 'Edit insurance' : 'New insurance'}
        </h2>
        <button
          onClick={handle_save}
          disabled={saving}
          className="text-sm text-indigo-600 font-semibold disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="p-4 space-y-5">

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Policy name</label>
            <input
              type="text"
              value={name}
              onChange={e => set_name(e.target.value)}
              placeholder="e.g. Family Health Plan"
              autoFocus
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Provider</label>
              <input
                type="text"
                value={provider}
                onChange={e => set_provider(e.target.value)}
                placeholder="e.g. HDFC Ergo"
                className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Type</label>
              <select
                value={ins_type}
                onChange={e => set_ins_type(e.target.value)}
                className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {INS_TYPES.map(t => (
                  <option key={t} value={t}>{t.charAt(0).toUpperCase() + t.slice(1)}</option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">
                Premium ({settings.currencySymbol})
              </label>
              <input
                type="text"
                inputMode="decimal"
                value={premium}
                onChange={e => set_premium(e.target.value)}
                placeholder="e.g. 12000"
                className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Frequency</label>
              <select
                value={frequency}
                onChange={e => set_frequency(e.target.value as InsuranceFrequency)}
                className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {(Object.keys(FREQ_LABELS) as InsuranceFrequency[]).map(f => (
                  <option key={f} value={f}>{FREQ_LABELS[f]}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Next due date</label>
            <input
              type="date"
              value={next_due_date}
              onChange={e => set_next_due_date(e.target.value)}
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">
              Coverage amount ({settings.currencySymbol}) — optional
            </label>
            <input
              type="text"
              inputMode="decimal"
              value={coverage}
              onChange={e => set_coverage(e.target.value)}
              placeholder="e.g. 500000"
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Notify me</label>
            <select
              value={notify_days_before === null ? 'off' : String(notify_days_before)}
              onChange={e => set_notify_days_before(e.target.value === 'off' ? null : parseInt(e.target.value))}
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="off">No reminder</option>
              <option value="0">Same day</option>
              <option value="1">1 day before</option>
              <option value="7">7 days before</option>
              <option value="15">15 days before</option>
            </select>
          </div>

          {error && <p className="text-sm text-red-500">{error}</p>}

          {is_edit && onDelete && (
            <button
              onClick={handle_delete}
              disabled={deleting}
              className="w-full py-2.5 text-sm font-medium text-red-600 border border-red-200 rounded-xl disabled:opacity-50"
            >
              {deleting ? 'Deleting…' : confirm_delete ? 'Tap again to confirm delete' : 'Delete insurance'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
