import { useState, useEffect } from 'react'
import { format } from 'date-fns'
import { newRecord } from '../lib/db'
import { save_event_local, EVENT_COLORS } from '../lib/calendar'
import { getSettings } from '../lib/settings'
import type { CalendarEvent, EventType, RepeatType } from '../lib/types'

interface EventFormProps {
  initial?: CalendarEvent | null
  initial_date?: string        // pre-fill date when creating from day view
  onSave: (event: CalendarEvent) => void
  onClose: () => void
}

const TYPE_LABELS: Record<EventType, string> = {
  birthday:    'Birthday',
  anniversary: 'Anniversary',
  special:     'Special',
  other:       'Other',
}

export function EventForm({ initial, initial_date, onSave, onClose }: EventFormProps) {
  const today_str = format(new Date(), 'yyyy-MM-dd')

  const [title,            set_title]            = useState(initial?.title ?? '')
  const [date_val,         set_date_val]          = useState(initial?.date ?? initial_date ?? today_str)
  const [ev_type,          set_ev_type]           = useState<EventType>(initial?.type ?? 'other')
  const [repeat,           set_repeat]            = useState<RepeatType>(initial?.repeat ?? 'none')
  const [start_year,       set_start_year]        = useState(
    initial?.startYear ? String(initial.startYear) : ''
  )
  const [notes,            set_notes]            = useState(initial?.notes ?? '')
  const [gift_notes,       set_gift_notes]        = useState(initial?.giftNotes ?? '')
  const [offsets,          set_offsets]           = useState<number[]>(
    initial?.reminderOffsets ?? []
  )
  const [title_error,      set_title_error]       = useState('')
  const [saving,           set_saving]            = useState(false)

  // Load default reminder offsets if creating a new event
  useEffect(() => {
    if (!initial) {
      getSettings().then(s => set_offsets(s.defaultReminderOffsets))
    }
  }, [initial])

  const is_yearly = repeat === 'yearly'
  const show_start_year = is_yearly && (ev_type === 'birthday' || ev_type === 'anniversary')
  const show_gift_notes = ev_type === 'birthday'

  async function handle_save() {
    const trimmed = title.trim()
    if (!trimmed) { set_title_error('Title is required.'); return }
    set_title_error('')
    set_saving(true)

    try {
      const year = start_year ? parseInt(start_year) : null
      let event: CalendarEvent
      if (initial) {
        event = {
          ...initial,
          title: trimmed,
          date: date_val,
          type: ev_type,
          repeat,
          startYear: year,
          reminderOffsets: offsets,
          notes,
          giftNotes: gift_notes,
          updatedAt: new Date().toISOString(),
        }
      } else {
        event = newRecord<CalendarEvent>({
          title: trimmed,
          date: date_val,
          type: ev_type,
          category: null,
          repeat,
          startYear: year,
          reminderOffsets: offsets,
          notes,
          giftNotes: gift_notes,
          rruleString: null,
        })
      }
      await save_event_local(event)
      onSave(event)
    } finally {
      set_saving(false)
    }
  }

  function toggle_offset(minutes: number) {
    set_offsets(prev =>
      prev.includes(minutes)
        ? prev.filter(o => o !== minutes)
        : [...prev, minutes].sort((a, b) => b - a)
    )
  }

  const preset_offsets = [
    { label: '1 day before', minutes: 1440 },
    { label: 'Morning of',   minutes: 480 },
    { label: '2 days before', minutes: 2880 },
    { label: '1 week before', minutes: 10080 },
  ]

  const dot_color = EVENT_COLORS[ev_type]

  return (
    /* Full-screen overlay */
    <div className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-gray-900">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 dark:border-gray-700">
        <button
          onClick={onClose}
          className="text-sm text-gray-500 dark:text-gray-400 font-medium"
        >
          Cancel
        </button>
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">
          {initial ? 'Edit event' : 'New event'}
        </h2>
        <button
          onClick={handle_save}
          disabled={saving}
          className="text-sm text-indigo-600 font-semibold disabled:opacity-50"
        >
          {saving ? 'Saving…' : 'Save'}
        </button>
      </div>

      {/* Form body — scrollable */}
      <div className="flex-1 overflow-y-auto">
        <div className="p-4 space-y-5">

          {/* Title */}
          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Title</label>
            <input
              type="text"
              value={title}
              onChange={e => { set_title(e.target.value); if (e.target.value.trim()) set_title_error('') }}
              placeholder="Event title"
              autoFocus
              className="w-full text-base border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
            {title_error && <p className="text-xs text-red-500 mt-1">{title_error}</p>}
          </div>

          {/* Date */}
          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Date</label>
            <input
              type="date"
              value={date_val}
              onChange={e => set_date_val(e.target.value)}
              className="w-full text-base border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {/* Type */}
          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">Type</label>
            <div className="flex gap-2 flex-wrap">
              {(Object.entries(TYPE_LABELS) as [EventType, string][]).map(([t, label]) => (
                <button
                  key={t}
                  onClick={() => set_ev_type(t)}
                  className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                    ev_type === t
                      ? 'text-white'
                      : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                  }`}
                  style={ev_type === t ? { backgroundColor: EVENT_COLORS[t] } : undefined}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Repeat */}
          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">Repeat</label>
            <div className="flex gap-2">
              {(['none', 'yearly'] as const).map(r => (
                <button
                  key={r}
                  onClick={() => set_repeat(r)}
                  className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                    repeat === r
                      ? 'bg-indigo-100 text-indigo-700'
                      : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                  }`}
                >
                  {r === 'none' ? 'Once' : 'Every year'}
                </button>
              ))}
            </div>
          </div>

          {/* Start year — only for birthdays / anniversaries with yearly repeat */}
          {show_start_year && (
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">
                {ev_type === 'birthday' ? 'Birth year (for age display)' : 'Year it started (for anniversary count)'}
              </label>
              <input
                type="number"
                value={start_year}
                onChange={e => set_start_year(e.target.value)}
                placeholder={ev_type === 'birthday' ? '1990' : '2015'}
                min="1900"
                max={new Date().getFullYear()}
                className="w-full text-base border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          )}

          {/* Reminders */}
          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">Reminders</label>
            <div className="flex gap-2 flex-wrap">
              {preset_offsets.map(({ label, minutes }) => (
                <button
                  key={minutes}
                  onClick={() => toggle_offset(minutes)}
                  className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${
                    offsets.includes(minutes)
                      ? 'bg-indigo-100 text-indigo-700'
                      : 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {offsets.length === 0 && (
              <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">No reminders set.</p>
            )}
          </div>

          {/* Notes */}
          <div>
            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Notes</label>
            <textarea
              value={notes}
              onChange={e => set_notes(e.target.value)}
              placeholder="Any notes…"
              rows={3}
              className="w-full text-sm border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          {/* Gift notes — birthday only */}
          {show_gift_notes && (
            <div>
              <label className="block text-xs font-medium text-gray-500 dark:text-gray-400 mb-1">Gift ideas</label>
              <textarea
                value={gift_notes}
                onChange={e => set_gift_notes(e.target.value)}
                placeholder="Gift ideas, preferences…"
                rows={2}
                className="w-full text-sm border border-gray-200 dark:border-gray-600 dark:bg-gray-800 dark:text-white dark:placeholder-gray-500 rounded-xl px-4 py-2.5 resize-none focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          )}

          {/* Type color preview */}
          <div className="flex items-center gap-2 pb-2">
            <span
              className="w-3 h-3 rounded-full flex-shrink-0"
              style={{ backgroundColor: dot_color }}
            />
            <span className="text-xs text-gray-400 dark:text-gray-500">
              Shown as {TYPE_LABELS[ev_type].toLowerCase()} on the calendar
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}
