import { describe, it, expect } from 'vitest'
import { classify_job } from '../lib/reminder_utils'

const NOW = new Date('2026-06-15T10:00:00.000Z')
const ms = (h: number) => h * 60 * 60 * 1000

function make_job(opts: {
  fire_offset_ms: number  // relative to NOW (negative = past, positive = future)
  sent: boolean
}) {
  const fire_at = new Date(NOW.getTime() + opts.fire_offset_ms).toISOString()
  return {
    fireAt: fire_at,
    sentAt: opts.sent ? new Date(NOW.getTime() - ms(1)).toISOString() : null,
  }
}

describe('classify_job', () => {
  it('skip_sent — job already has sentAt', () => {
    const job = make_job({ fire_offset_ms: -ms(1), sent: true })
    expect(classify_job(job, NOW)).toBe('skip_sent')
  })

  it('skip_future — fireAt is in the future', () => {
    const job = make_job({ fire_offset_ms: ms(2), sent: false })
    expect(classify_job(job, NOW)).toBe('skip_future')
  })

  it('send — fireAt is in the past, within 24 h, not yet sent', () => {
    const job = make_job({ fire_offset_ms: -ms(1), sent: false })
    expect(classify_job(job, NOW)).toBe('send')
  })

  it('send — fireAt is exactly at NOW', () => {
    const job = { fireAt: NOW.toISOString(), sentAt: null }
    expect(classify_job(job, NOW)).toBe('send')
  })

  it('skip_expired — fireAt is more than 24 h in the past', () => {
    const job = make_job({ fire_offset_ms: -ms(25), sent: false })
    expect(classify_job(job, NOW)).toBe('skip_expired')
  })

  it('skip_expired — fireAt is exactly 24 h + 1 ms in the past', () => {
    const job = make_job({ fire_offset_ms: -(24 * 60 * 60 * 1000 + 1), sent: false })
    expect(classify_job(job, NOW)).toBe('skip_expired')
  })

  it('send — fireAt is exactly 24 h in the past (boundary: not yet expired)', () => {
    // 24 h exactly: now - fire = 24*3600*1000, which is NOT > EXPIRY_MS, so → send
    const job = make_job({ fire_offset_ms: -ms(24), sent: false })
    expect(classify_job(job, NOW)).toBe('send')
  })

  it('skip_sent takes priority over skip_expired', () => {
    const job = make_job({ fire_offset_ms: -ms(48), sent: true })
    expect(classify_job(job, NOW)).toBe('skip_sent')
  })
})
