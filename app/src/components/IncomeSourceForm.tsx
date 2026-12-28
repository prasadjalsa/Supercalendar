import { useState } from 'react'
import { newRecord } from '../lib/db'
import { save_income_source } from '../lib/money'
import { useSettings } from '../hooks/useSettings'
import type { IncomeSource } from '../lib/types'

interface IncomeSourceFormProps {
  initial?: IncomeSource | null
  onSave: () => void
  onClose: () => void
  onDelete?: () => Promise<void>
}

export function IncomeSourceForm({ initial, onSave, onClose, onDelete }: IncomeSourceFormProps) {
  const is_edit = !!initial
  const settings = useSettings()

  const [name,            set_name]           = useState(initial?.name ?? '')
  const [src_type,        set_src_type]       = useState<'fixed' | 'variable'>(initial?.type ?? 'fixed')
  const [expected_amount, set_expected_amount] = useState(initial?.expectedAmount ?? '')
  const [debit_day,       set_debit_day]      = useState(() => {
    if (initial?.rruleString) {
      const match = initial.rruleString.match(/BYMONTHDAY=(\d+)/)
      return match ? match[1] : '1'
    }
    return '1'
  })

  const [error,          set_error]          = useState('')
  const [saving,         set_saving]         = useState(false)
  const [deleting,       set_deleting]       = useState(false)
  const [confirm_delete, set_confirm_delete] = useState(false)

  async function handle_save() {
    if (!name.trim()) { set_error('Name is required.'); return }
    if (src_type === 'fixed' && !parseFloat(expected_amount)) {
      set_error('Enter a valid expected amount.')
      return
    }
    const day = Math.max(1, Math.min(28, parseInt(debit_day) || 1))
    set_error('')
    set_saving(true)
    try {
      const rrule_string = `FREQ=MONTHLY;BYMONTHDAY=${day}`
      const fields: Omit<IncomeSource, 'id' | 'createdAt' | 'updatedAt' | 'deletedAt' | 'schemaVersion'> = {
        name:           name.trim(),
        type:           src_type,
        expectedAmount: src_type === 'fixed' ? String(parseFloat(expected_amount)) : '0',
        rruleString:    rrule_string,
      }
      const record: IncomeSource = initial
        ? { ...initial, ...fields, updatedAt: new Date().toISOString() }
        : newRecord<IncomeSource>(fields)
      await save_income_source(record)
      onSave()
    } catch (e) {
      set_error(e instanceof Error ? e.message : 'Failed to save.')
      set_saving(false)
    }
  }

  async function handle_delete() {
    if (!confirm_delete) { set_confirm_delete(true); return }
    set_deleting(true)
    try {
      await onDelete!()
    } finally {
      set_deleting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-gray-900">
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-700">
        <button onClick={onClose} className="text-sm text-gray-500 dark:text-gray-400 font-medium">Cancel</button>
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">
          {is_edit ? 'Edit income source' : 'New income source'}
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
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Name</label>
            <input
              type="text"
              value={name}
              onChange={e => set_name(e.target.value)}
              placeholder="e.g. Salary, Freelance"
              autoFocus
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">Type</label>
            <div className="flex gap-2">
              {(['fixed', 'variable'] as const).map(t => (
                <button
                  key={t}
                  onClick={() => set_src_type(t)}
                  className={`flex-1 py-2 rounded-xl text-sm font-medium transition-colors ${
                    src_type === t ? 'bg-indigo-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                  }`}
                >
                  {t === 'fixed' ? 'Fixed' : 'Variable'}
                </button>
              ))}
            </div>
            <p className="text-xs text-gray-400 dark:text-gray-500 mt-1.5">
              {src_type === 'fixed'
                ? 'Forecast uses the expected amount every month.'
                : 'Forecast uses the minimum of your last 6 months of actual income.'}
            </p>
          </div>

          {src_type === 'fixed' && (
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Expected monthly amount ({settings.currencySymbol})</label>
              <input
                type="text"
                inputMode="decimal"
                value={expected_amount}
                onChange={e => set_expected_amount(e.target.value)}
                placeholder="e.g. 50000"
                className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Day of month credited (1–28)</label>
            <input
              type="number"
              value={debit_day}
              onChange={e => set_debit_day(e.target.value)}
              min="1"
              max="28"
              className="w-full text-base border border-gray-200 dark:border-gray-600 bg-white text-gray-900 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {error && <p className="text-sm text-red-500">{error}</p>}

          {is_edit && onDelete && (
            <button
              onClick={handle_delete}
              disabled={deleting}
              className="w-full py-2.5 text-sm font-medium text-red-600 border border-red-200 rounded-xl disabled:opacity-50"
            >
              {deleting ? 'Deleting…' : confirm_delete ? 'Tap again to confirm delete' : 'Delete income source'}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
