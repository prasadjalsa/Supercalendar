import { useState } from 'react'
import { save_task, delete_task } from '../lib/tasks'
import { newRecord } from '../lib/db'
import type { Task } from '../lib/types'

interface TaskFormProps {
  initial?: Task | null
  onSave: () => void
  onClose: () => void
  onDelete?: () => Promise<void>
}

type RepeatPreset = 'every_day' | 'weekdays' | 'weekly' | 'monthly' | 'custom'

const WEEKDAYS_RRULE = 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR'
const DOW_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const DOW_BYDAY = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU']

function rrule_to_preset(rrule: string | null): RepeatPreset {
  if (rrule === null)                return 'every_day'
  if (rrule === WEEKDAYS_RRULE)      return 'weekdays'
  if (rrule.startsWith('FREQ=WEEKLY;BYDAY=') && rrule.split('BYDAY=')[1]?.split(',').length === 1) return 'weekly'
  if (rrule.startsWith('FREQ=MONTHLY;BYMONTHDAY=')) return 'monthly'
  return 'custom'
}

function preset_to_rrule(
  preset: RepeatPreset,
  weekly_dow: number,     // 0=Mon … 6=Sun
  monthly_dom: number,    // 1–28
  custom: string,
): string | null {
  if (preset === 'every_day') return null
  if (preset === 'weekdays')  return WEEKDAYS_RRULE
  if (preset === 'weekly')    return `FREQ=WEEKLY;BYDAY=${DOW_BYDAY[weekly_dow]}`
  if (preset === 'monthly')   return `FREQ=MONTHLY;BYMONTHDAY=${monthly_dom}`
  return custom || null
}

export function TaskForm({ initial, onSave, onClose, onDelete }: TaskFormProps) {
  const [title,       set_title]       = useState(initial?.title ?? '')
  const [preset,      set_preset]      = useState<RepeatPreset>(() => rrule_to_preset(initial?.rruleString ?? null))
  const [weekly_dow,  set_weekly_dow]  = useState(0)   // Mon default
  const [monthly_dom, set_monthly_dom] = useState(1)
  const [custom_rrule, set_custom_rrule] = useState(initial?.rruleString ?? '')
  const [time,        set_time]        = useState(initial?.time ?? '')
  const [priority,    set_priority]    = useState<'low' | 'medium' | 'high'>(initial?.priority ?? 'medium')
  const [active,      set_active]      = useState(initial?.active ?? true)
  const [saving,      set_saving]      = useState(false)
  const [deleting,    set_deleting]    = useState(false)
  const [confirm_delete, set_confirm_delete] = useState(false)

  async function handle_save() {
    if (!title.trim()) return
    set_saving(true)
    try {
      const rrule_str = preset_to_rrule(preset, weekly_dow, monthly_dom, custom_rrule)
      if (initial) {
        await save_task({
          ...initial,
          title:       title.trim(),
          rruleString: rrule_str,
          time:        time || null,
          priority,
          active,
          updatedAt:   new Date().toISOString(),
        })
      } else {
        await save_task(newRecord<Task>({
          title:       title.trim(),
          rruleString: rrule_str,
          time:        time || null,
          priority,
          category:    null,
          active,
        }))
      }
      onSave()
    } finally {
      set_saving(false)
    }
  }

  async function handle_delete() {
    if (!initial || !onDelete) return
    set_deleting(true)
    try {
      await delete_task(initial.id)
      await onDelete()
    } finally {
      set_deleting(false)
    }
  }

  const PRESETS: { key: RepeatPreset; label: string }[] = [
    { key: 'every_day', label: 'Every day' },
    { key: 'weekdays',  label: 'Weekdays'  },
    { key: 'weekly',    label: 'Weekly'    },
    { key: 'monthly',   label: 'Monthly'   },
    { key: 'custom',    label: 'Custom'    },
  ]

  const PRIORITIES: { key: 'low' | 'medium' | 'high'; label: string; color: string }[] = [
    { key: 'low',    label: 'Low',    color: 'text-gray-600 bg-gray-100 dark:bg-gray-700 border-gray-300 dark:border-gray-500' },
    { key: 'medium', label: 'Medium', color: 'text-amber-700 bg-amber-50 dark:bg-amber-900/30 border-amber-300 dark:border-amber-600' },
    { key: 'high',   label: 'High',   color: 'text-green-700 bg-green-50 dark:bg-green-900/30 border-green-300 dark:border-green-600' },
  ]

  return (
    <div className="fixed inset-0 bg-white dark:bg-gray-900 z-50 flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-700">
        <button onClick={onClose} className="text-sm text-gray-500 dark:text-gray-400 font-medium">Cancel</button>
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">{initial ? 'Edit task' : 'New task'}</h2>
        <button
          onClick={handle_save}
          disabled={saving || !title.trim()}
          className="text-sm font-semibold text-indigo-600 disabled:opacity-40"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-5 space-y-6">

        {/* Title */}
        <div>
          <label className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">Title</label>
          <input
            type="text"
            value={title}
            onChange={e => set_title(e.target.value)}
            placeholder="e.g. Morning yoga"
            autoFocus
            className="mt-2 w-full text-base border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        {/* Repeat preset */}
        <div>
          <label className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">Repeat</label>
          <div className="mt-2 flex flex-wrap gap-2">
            {PRESETS.map(p => (
              <button
                key={p.key}
                onClick={() => set_preset(p.key)}
                className={`px-3 py-1.5 rounded-lg text-sm font-medium border transition-colors
                  ${preset === p.key
                    ? 'bg-indigo-600 text-white border-indigo-600'
                    : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'}`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Weekly day picker */}
          {preset === 'weekly' && (
            <div className="mt-3 flex flex-wrap gap-2">
              {DOW_NAMES.map((name, i) => (
                <button
                  key={i}
                  onClick={() => set_weekly_dow(i)}
                  className={`w-10 h-10 rounded-full text-sm font-medium border transition-colors
                    ${weekly_dow === i
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-300 border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'}`}
                >
                  {name}
                </button>
              ))}
            </div>
          )}

          {/* Monthly day picker */}
          {preset === 'monthly' && (
            <div className="mt-3">
              <label className="text-xs text-gray-500 dark:text-gray-400">Day of month</label>
              <input
                type="number"
                min={1}
                max={28}
                value={monthly_dom}
                onChange={e => set_monthly_dom(Math.max(1, Math.min(28, parseInt(e.target.value) || 1)))}
                className="mt-1 w-24 border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">Max 28 to work in all months.</p>
            </div>
          )}

          {/* Custom rrule input */}
          {preset === 'custom' && (
            <div className="mt-3">
              <label className="text-xs text-gray-500 dark:text-gray-400">RRule string</label>
              <input
                type="text"
                value={custom_rrule}
                onChange={e => set_custom_rrule(e.target.value)}
                placeholder="e.g. FREQ=WEEKLY;INTERVAL=2;BYDAY=MO"
                className="mt-1 w-full border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          )}
        </div>

        {/* Time (optional push reminder) */}
        <div>
          <label className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">Reminder time</label>
          <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">Leave blank for no reminder.</p>
          <input
            type="time"
            value={time}
            onChange={e => set_time(e.target.value)}
            className="mt-2 w-40 border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
          />
        </div>

        {/* Priority */}
        <div>
          <label className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">Priority</label>
          <div className="mt-2 flex gap-2">
            {PRIORITIES.map(p => (
              <button
                key={p.key}
                onClick={() => set_priority(p.key)}
                className={`flex-1 py-2 rounded-xl text-sm font-semibold border transition-colors
                  ${priority === p.key ? p.color : 'bg-white dark:bg-gray-800 text-gray-500 dark:text-gray-400 border-gray-200 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700'}`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Active toggle */}
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-gray-900 dark:text-white">Active</p>
            <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">Inactive tasks won't appear in Today.</p>
          </div>
          <button
            role="switch"
            aria-checked={active}
            onClick={() => set_active(!active)}
            className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors
              ${active ? 'bg-indigo-600' : 'bg-gray-200 dark:bg-gray-600'}`}
          >
            <span className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform
              ${active ? 'translate-x-6' : 'translate-x-1'}`}
            />
          </button>
        </div>

        {/* Delete */}
        {initial && onDelete && (
          <div className="pt-2">
            {confirm_delete ? (
              <div className="flex items-center gap-3">
                <span className="text-sm text-gray-600 dark:text-gray-300">Delete this task?</span>
                <button
                  onClick={handle_delete}
                  disabled={deleting}
                  className="text-sm font-semibold text-red-600"
                >
                  {deleting ? 'Deleting…' : 'Delete'}
                </button>
                <button onClick={() => set_confirm_delete(false)} className="text-sm text-gray-400 dark:text-gray-500">Cancel</button>
              </div>
            ) : (
              <button
                onClick={() => set_confirm_delete(true)}
                className="text-sm font-medium text-red-500"
              >
                Delete task
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
