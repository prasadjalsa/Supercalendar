import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { db, restore, hardDelete } from '../lib/db'
import { useSyncRefresh } from '../hooks/useSyncRefresh'
import type { BaseRecord } from '../lib/types'

interface DeletedRow extends BaseRecord {
  _table: string
}

const TABLES = [
  'events', 'dayNotes', 'tasks', 'taskLogs', 'categories',
  'accounts', 'loans', 'fds', 'rds', 'investments', 'insurances', 'cardEmis',
  'transactions', 'recurringTransactions', 'incomeSources', 'bills',
  'subscriptions', 'yearlyExpenses', 'budgets', 'goals', 'splitEntries',
] as const

type TableName = typeof TABLES[number]

export function RecycleBinPage() {
  const navigate = useNavigate()
  const [rows,         setRows]         = useState<DeletedRow[]>([])
  const [confirm_clear, set_confirm_clear] = useState(false)
  const refresh_key = useSyncRefresh()

  async function load() {
    const all: DeletedRow[] = []
    for (const t of TABLES) {
      const tbl = db[t as TableName] as import('dexie').Table<BaseRecord>
      const deleted = await tbl.filter(r => r.deletedAt !== null).toArray()
      deleted.forEach(r => all.push({ ...r, _table: t }))
    }
    all.sort((a, b) => (b.deletedAt ?? '').localeCompare(a.deletedAt ?? ''))
    setRows(all)
  }

  useEffect(() => { void load() }, [refresh_key])

  async function handleRestore(row: DeletedRow) {
    const tbl = db[row._table as TableName] as import('dexie').Table<BaseRecord>
    await restore(tbl, row.id)
    await load()
  }

  async function handleDelete(row: DeletedRow) {
    const tbl = db[row._table as TableName] as import('dexie').Table<BaseRecord>
    await hardDelete(tbl, row.id)
    await load()
  }

  async function handleClearAll() {
    for (const t of TABLES) {
      const tbl = db[t as TableName] as import('dexie').Table<BaseRecord>
      await tbl.filter(r => r.deletedAt !== null).delete()
    }
    set_confirm_clear(false)
    setRows([])
  }

  return (
    <div className="p-4">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <button onClick={() => navigate(-1)} className="p-1 -ml-1 text-gray-500 dark:text-gray-400">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path d="M15 18l-6-6 6-6" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </button>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-white">Recycle bin</h1>
        </div>

        {rows.length > 0 && (
          confirm_clear ? (
            <span className="flex items-center gap-2">
              <span className="text-xs text-gray-500 dark:text-gray-400">Delete all {rows.length} items?</span>
              <button onClick={handleClearAll} className="text-xs font-semibold text-red-600">Yes, clear</button>
              <button onClick={() => set_confirm_clear(false)} className="text-xs text-gray-400 dark:text-gray-500">Cancel</button>
            </span>
          ) : (
            <button
              onClick={() => set_confirm_clear(true)}
              className="text-xs font-medium text-red-500 border border-red-200 rounded-lg px-3 py-1.5"
            >
              Clear all
            </button>
          )
        )}
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-gray-400 text-center mt-12">Recycle bin is empty.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map(row => (
            <li key={`${row._table}-${row.id}`}
                className="bg-white dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700 p-3 flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-gray-800 dark:text-gray-100 truncate">{row.id}</p>
                <p className="text-xs text-gray-400 dark:text-gray-500">{row._table} · deleted {row.deletedAt?.slice(0, 10)}</p>
              </div>
              <button
                onClick={() => handleRestore(row)}
                className="text-xs font-medium text-indigo-600 dark:text-indigo-400 px-2 py-1 rounded-lg hover:bg-indigo-50 dark:hover:bg-indigo-900/30"
              >
                Restore
              </button>
              <button
                onClick={() => handleDelete(row)}
                className="text-xs font-medium text-red-500 px-2 py-1 rounded-lg hover:bg-red-50 dark:hover:bg-red-900/30"
              >
                Delete
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
