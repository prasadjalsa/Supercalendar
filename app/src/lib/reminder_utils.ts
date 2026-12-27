import type { ReminderJob, ReminderJobAction } from './types'

const EXPIRY_MS = 24 * 60 * 60 * 1000  // skip jobs older than 24 h

// Pure function: no Firebase, safe to import in tests.
export function classify_job(
  job: Pick<ReminderJob, 'fireAt' | 'sentAt'>,
  now: Date
): ReminderJobAction {
  if (job.sentAt !== null) return 'skip_sent'
  const fire = new Date(job.fireAt)
  if (fire > now) return 'skip_future'
  if (now.getTime() - fire.getTime() > EXPIRY_MS) return 'skip_expired'
  return 'send'
}
