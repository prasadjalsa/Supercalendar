import { useState, useEffect } from 'react'
import { format, subDays } from 'date-fns'
import { useAuth } from '../contexts/AuthContext'
import { useSyncRefresh } from '../hooks/useSyncRefresh'
import { SyncIndicator } from '../components/SyncIndicator'
import {
  list_tasks, save_task_log, list_task_logs_for_task, get_task_log,
  tasks_due_on, task_streak, build_task_reminders, repeat_description, new_task_log,
} from '../lib/tasks'
import { schedule_reminder_jobs, cancel_task_carry_reminder } from '../lib/notifications'
import { TaskForm } from '../components/TaskForm'
import type { Task, TaskLog } from '../lib/types'

const PRIORITY_DOT: Record<string, string> = {
  high:   'bg-green-500',
  medium: 'bg-amber-400',
  low:    'bg-gray-300',
}

export function TasksPage() {
  const today_str = format(new Date(), 'yyyy-MM-dd')
  const { uid, data_key } = useAuth()
  const refresh_key = useSyncRefresh()

  const [tasks,         set_tasks]         = useState<Task[]>([])
  const [today_logs,    set_today_logs]    = useState<Record<string, TaskLog>>({})
  const [all_logs,      set_all_logs]      = useState<Record<string, TaskLog[]>>({})
  const [loading,       set_loading]       = useState(true)
  const [load_error,    set_load_error]    = useState<string | null>(null)
  const [saving,        set_saving]        = useState<string | null>(null)
  const [show_form,     set_show_form]     = useState(false)
  const [editing_task,  set_editing_task]  = useState<Task | null>(null)

  useEffect(() => { void load_data() }, [refresh_key])

  async function load_data() {
    set_loading(true)
    set_load_error(null)
    try {
      const loaded = await list_tasks()
      set_tasks(loaded)

      // Today's logs
      const t_logs: Record<string, TaskLog> = {}
      for (const task of loaded) {
        const log = await get_task_log(task.id, today_str)
        if (log) t_logs[task.id] = log
      }
      set_today_logs(t_logs)

      // Last 60 days of logs per task (for streak computation)
      const a_logs: Record<string, TaskLog[]> = {}
      const since = format(subDays(new Date(), 60), 'yyyy-MM-dd')
      for (const task of loaded) {
        const logs = await list_task_logs_for_task(task.id)
        a_logs[task.id] = logs.filter(l => l.date >= since)
      }
      set_all_logs(a_logs)
    } catch (e) {
      set_load_error(e instanceof Error ? e.message : 'Failed to load tasks.')
    } finally {
      set_loading(false)
    }
  }

  async function handle_log(task: Task, status: 'done' | 'skipped') {
    set_saving(task.id)
    try {
      await save_task_log(new_task_log(task.id, today_str, status))
      if (status === 'done' && uid) void cancel_task_carry_reminder(uid, task.id)
      await load_data()
    } finally {
      set_saving(null)
    }
  }

  async function after_task_save() {
    set_show_form(false)
    set_editing_task(null)
    await load_data()
    // Schedule FCM reminders for tasks with time set
    if (uid && data_key) {
      const updated = await list_tasks()
      const reminders = build_task_reminders(updated, new Date(), 14)
      void schedule_reminder_jobs(uid, data_key, reminders)
    }
  }

  // Form overlay — full screen
  if (show_form) {
    return (
      <TaskForm
        initial={editing_task}
        onSave={after_task_save}
        onClose={() => { set_show_form(false); set_editing_task(null) }}
        onDelete={editing_task ? async () => {
          set_show_form(false)
          set_editing_task(null)
          await load_data()
        } : undefined}
      />
    )
  }

  const due_today   = tasks.filter(t => t.active).filter(t => tasks_due_on([t], today_str).length > 0)
  const active_tasks = tasks.filter(t => t.active)

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-4 pt-4 pb-2 flex items-center justify-between">
        <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Tasks</h1>
        <div className="flex items-center gap-3">
          <SyncIndicator />
          <button
            onClick={() => { set_editing_task(null); set_show_form(true) }}
            className="text-sm font-semibold text-indigo-600"
          >
            + Add
          </button>
        </div>
      </div>

      {load_error && (
        <div className="mx-4 my-2 p-3 bg-red-50 dark:bg-red-900/30 rounded-xl flex items-center justify-between gap-3">
          <p className="text-xs text-red-600 dark:text-red-400">{load_error}</p>
          <button onClick={() => void load_data()} className="text-xs text-red-600 dark:text-red-400 font-medium underline shrink-0">Retry</button>
        </div>
      )}

      {loading ? (
        <div className="flex-1 flex items-center justify-center">
          <div className="w-6 h-6 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-4 py-2 space-y-6 pb-24">

          {/* Today section */}
          <section>
            <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-2">Today</p>
            {due_today.length === 0 ? (
              <p className="text-sm text-gray-400 py-4 text-center">Nothing due today.</p>
            ) : (
              <div className="space-y-2">
                {due_today.map(task => {
                  const log     = today_logs[task.id]
                  const streak  = task_streak(task, all_logs[task.id] ?? [], today_str)
                  const is_done = log?.status === 'done'
                  const is_skip = log?.status === 'skipped'

                  return (
                    <div
                      key={task.id}
                      className={`bg-white dark:bg-gray-800 rounded-2xl border p-4 shadow-sm flex items-center gap-3
                        ${is_done ? 'border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-900/20' : is_skip ? 'border-gray-200 dark:border-gray-700 opacity-60' : 'border-gray-100 dark:border-gray-700'}`}
                    >
                      {/* Priority dot */}
                      <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${PRIORITY_DOT[task.priority]}`} />

                      {/* Task info */}
                      <div className="flex-1 min-w-0">
                        <p className={`text-sm font-medium ${is_done ? 'line-through text-gray-400 dark:text-gray-500' : 'text-gray-900 dark:text-white'}`}>
                          {task.title}
                        </p>
                        <div className="flex items-center gap-2 mt-0.5">
                          {task.time && (
                            <span className="text-xs text-gray-400 dark:text-gray-500">{task.time}</span>
                          )}
                          {streak > 0 && (
                            <span className="text-xs text-orange-500 font-medium">🔥 {streak}</span>
                          )}
                        </div>
                      </div>

                      {/* Actions */}
                      {log ? (
                        <span className={`text-xs font-semibold px-2 py-1 rounded-lg flex-shrink-0
                          ${is_done ? 'bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-400' : 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400'}`}>
                          {is_done ? 'Done ✓' : 'Skipped'}
                        </span>
                      ) : (
                        <div className="flex gap-1.5 flex-shrink-0">
                          <button
                            onClick={() => handle_log(task, 'done')}
                            disabled={saving === task.id}
                            className="text-xs font-semibold text-white bg-indigo-600 px-2.5 py-1.5 rounded-lg disabled:opacity-50"
                          >
                            Done
                          </button>
                          <button
                            onClick={() => handle_log(task, 'skipped')}
                            disabled={saving === task.id}
                            className="text-xs font-semibold text-gray-600 dark:text-gray-300 bg-gray-100 dark:bg-gray-700 px-2.5 py-1.5 rounded-lg disabled:opacity-50"
                          >
                            Skip
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </section>

          {/* All tasks section */}
          <section>
            <p className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wide mb-2">All tasks</p>
            {active_tasks.length === 0 ? (
              <div className="text-center py-8 space-y-2">
                <p className="text-gray-400 text-sm">No tasks yet.</p>
                <p className="text-gray-400 text-xs">Add a recurring task to get started.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {active_tasks.map(task => {
                  const streak = task_streak(task, all_logs[task.id] ?? [], today_str)
                  return (
                    <button
                      key={task.id}
                      onClick={() => { set_editing_task(task); set_show_form(true) }}
                      className="w-full bg-white dark:bg-gray-800 rounded-2xl border border-gray-100 dark:border-gray-700 shadow-sm p-4 text-left flex items-center gap-3"
                    >
                      <span className={`w-2.5 h-2.5 rounded-full flex-shrink-0 ${PRIORITY_DOT[task.priority]}`} />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-gray-900 dark:text-white">{task.title}</p>
                        <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">{repeat_description(task.rruleString)}</p>
                      </div>
                      {streak > 0 && (
                        <span className="text-xs text-orange-500 font-medium flex-shrink-0">🔥 {streak}</span>
                      )}
                      <svg className="w-4 h-4 text-gray-300 dark:text-gray-600 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path d="M9 18l6-6-6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                      </svg>
                    </button>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
