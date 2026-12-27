import { describe, it, expect } from 'vitest'
import { validateBackup } from '../lib/backup'
import { DEFAULT_SETTINGS } from '../lib/settings'

describe('DEFAULT_SETTINGS', () => {
  it('defaults to INR and India', () => {
    expect(DEFAULT_SETTINGS.currency).toBe('INR')
    expect(DEFAULT_SETTINGS.currencySymbol).toBe('₹')
    expect(DEFAULT_SETTINGS.country).toBe('IN')
  })

  it('week starts on Monday', () => {
    expect(DEFAULT_SETTINGS.weekStart).toBe(1)
  })

  it('has two default reminder offsets', () => {
    expect(DEFAULT_SETTINGS.defaultReminderOffsets).toHaveLength(2)
  })
})

describe('validateBackup', () => {
  it('rejects null', () => {
    expect(validateBackup(null).valid).toBe(false)
  })

  it('rejects missing version', () => {
    expect(validateBackup({}).valid).toBe(false)
  })

  it('rejects wrong version', () => {
    expect(validateBackup({ version: 99, data: {} }).valid).toBe(false)
  })

  it('rejects encrypted backup without ciphertext fields', () => {
    expect(validateBackup({ version: 1, encrypted: true, data: {} }).valid).toBe(false)
  })

  it('accepts a valid encrypted backup with c and iv', () => {
    const backup = {
      version: 1,
      encrypted: true,
      exportedAt: new Date().toISOString(),
      appVersion: '0.1.0',
      c: 'someciphertext',
      iv: 'someiv',
    }
    expect(validateBackup(backup).valid).toBe(true)
  })

  it('rejects missing data', () => {
    expect(validateBackup({ version: 1, encrypted: false }).valid).toBe(false)
  })

  it('accepts a valid unencrypted backup', () => {
    const backup = { version: 1, encrypted: false, exportedAt: new Date().toISOString(), appVersion: '0.1.0', data: {} }
    expect(validateBackup(backup).valid).toBe(true)
  })
})
