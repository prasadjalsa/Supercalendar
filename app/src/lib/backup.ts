import { db } from './db'
import { getSettings, markBackupDone } from './settings'
import { encrypt_json, decrypt_json } from './crypto'
import type { BackupFile, BackupData } from './types'

const BACKUP_VERSION = 1
const APP_VERSION = '0.1.0'

async function collect_data(): Promise<BackupData> {
  const [
    events, dayNotes, tasks, taskLogs, categories,
    accounts, loans, fds, rds, investments, insurances, cardEmis,
    transactions, recurringTransactions, incomeSources, bills, subscriptions,
    yearlyExpenses, budgets, goals, splitEntries, importRules,
    settings,
  ] = await Promise.all([
    db.events.toArray(),
    db.dayNotes.toArray(),
    db.tasks.toArray(),
    db.taskLogs.toArray(),
    db.categories.toArray(),
    db.accounts.toArray(),
    db.loans.toArray(),
    db.fds.toArray(),
    db.rds.toArray(),
    db.investments.toArray(),
    db.insurances.toArray(),
    db.cardEmis.toArray(),
    db.transactions.toArray(),
    db.recurringTransactions.toArray(),
    db.incomeSources.toArray(),
    db.bills.toArray(),
    db.subscriptions.toArray(),
    db.yearlyExpenses.toArray(),
    db.budgets.toArray(),
    db.goals.toArray(),
    db.splitEntries.toArray(),
    db.importRules.toArray(),
    getSettings(),
  ])
  return {
    events, dayNotes, tasks, taskLogs, categories,
    accounts, loans, fds, rds, investments, insurances, cardEmis,
    transactions, recurringTransactions, incomeSources, bills, subscriptions,
    yearlyExpenses, budgets, goals, splitEntries, importRules,
    settings,
  }
}

export async function exportData(): Promise<BackupFile> {
  const data = await collect_data()
  return {
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    appVersion: APP_VERSION,
    encrypted: false,
    data,
  }
}

export async function downloadBackup(data_key?: CryptoKey): Promise<void> {
  const data = await collect_data()
  const now = new Date().toISOString()

  let file: BackupFile
  if (data_key) {
    const { c, iv } = await encrypt_json(data, data_key)
    file = { version: BACKUP_VERSION, exportedAt: now, appVersion: APP_VERSION, encrypted: true, c, iv }
  } else {
    file = { version: BACKUP_VERSION, exportedAt: now, appVersion: APP_VERSION, encrypted: false, data }
  }

  const json = JSON.stringify(file, null, 2)
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `supercalendar-backup-${now.slice(0, 10)}.json`
  a.click()
  URL.revokeObjectURL(url)
  await markBackupDone()
}

export function validateBackup(raw: unknown): { valid: boolean; error?: string } {
  if (typeof raw !== 'object' || raw === null) {
    return { valid: false, error: 'Not a valid JSON object.' }
  }
  const b = raw as Record<string, unknown>
  if (typeof b.version !== 'number') {
    return { valid: false, error: 'Missing or invalid version field.' }
  }
  if (b.version !== BACKUP_VERSION) {
    return { valid: false, error: `Unknown backup version ${b.version}. Expected ${BACKUP_VERSION}.` }
  }
  if (b.encrypted === true) {
    if (typeof b.c !== 'string' || typeof b.iv !== 'string') {
      return { valid: false, error: 'Encrypted backup is missing ciphertext fields.' }
    }
    return { valid: true }
  }
  if (typeof b.data !== 'object' || b.data === null) {
    return { valid: false, error: 'Missing data field.' }
  }
  return { valid: true }
}

export async function importData(
  file: File,
  data_key?: CryptoKey
): Promise<{ success: boolean; error?: string }> {
  let raw: unknown
  try {
    raw = JSON.parse(await file.text())
  } catch {
    return { success: false, error: 'File is not valid JSON.' }
  }

  const check = validateBackup(raw)
  if (!check.valid) return { success: false, error: check.error }

  const backup = raw as BackupFile
  let data: BackupData

  if (backup.encrypted) {
    if (!data_key) {
      return { success: false, error: 'This backup is encrypted. Sign in first to import it.' }
    }
    try {
      data = (await decrypt_json(backup.c, backup.iv, data_key)) as BackupData
    } catch {
      return { success: false, error: 'Failed to decrypt backup. Wrong key?' }
    }
  } else {
    data = backup.data
  }

  try {
    await db.transaction('rw', [
      db.events, db.dayNotes, db.tasks, db.taskLogs, db.categories,
      db.accounts, db.loans, db.fds, db.rds, db.investments,
      db.insurances, db.cardEmis, db.transactions, db.recurringTransactions,
      db.incomeSources, db.bills, db.subscriptions, db.yearlyExpenses,
      db.budgets, db.goals, db.splitEntries, db.importRules, db.settings,
    ], async () => {
      await Promise.all([
        db.events.bulkPut(data.events),
        db.dayNotes.bulkPut(data.dayNotes),
        db.tasks.bulkPut(data.tasks),
        db.taskLogs.bulkPut(data.taskLogs),
        db.categories.bulkPut(data.categories),
        db.accounts.bulkPut(data.accounts),
        db.loans.bulkPut(data.loans),
        db.fds.bulkPut(data.fds),
        db.rds.bulkPut(data.rds),
        db.investments.bulkPut(data.investments),
        db.insurances.bulkPut(data.insurances),
        db.cardEmis.bulkPut(data.cardEmis),
        db.transactions.bulkPut(data.transactions),
        db.recurringTransactions.bulkPut(data.recurringTransactions),
        db.incomeSources.bulkPut(data.incomeSources),
        db.bills.bulkPut(data.bills),
        db.subscriptions.bulkPut(data.subscriptions),
        db.yearlyExpenses.bulkPut(data.yearlyExpenses),
        db.budgets.bulkPut(data.budgets),
        db.goals.bulkPut(data.goals),
        db.splitEntries.bulkPut(data.splitEntries),
        db.importRules.bulkPut(data.importRules),
        db.settings.put({ key: 'app_settings', value: data.settings }),
      ])
    })
    return { success: true }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error during import.' }
  }
}
