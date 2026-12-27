/**
 * Pure, side-effect-free functions for selecting reminder jobs to send.
 * Shared by send.js (production) and the vitest test suite.
 */

const EXPIRY_MS = 24 * 60 * 60 * 1000 // skip jobs older than 24 h

/**
 * @param {{ fireAt: string, sentAt: string | null }} job
 * @param {Date} now
 * @returns {'send' | 'skip_sent' | 'skip_future' | 'skip_expired'}
 */
export function classify_job(job, now) {
  if (job.sentAt !== null) return 'skip_sent'
  const fire = new Date(job.fireAt)
  if (fire > now)                              return 'skip_future'
  if (now.getTime() - fire.getTime() > EXPIRY_MS) return 'skip_expired'
  return 'send'
}

/**
 * Given a list of raw Firestore job objects and the current time, returns the
 * subset that should actually receive an FCM message.
 *
 * @param {Array<{ id: string, fireAt: string, sentAt: string | null }>} jobs
 * @param {Date} now
 * @returns {Array<{ id: string, fireAt: string, sentAt: string | null }>}
 */
export function select_jobs_to_send(jobs, now) {
  return jobs.filter(j => classify_job(j, now) === 'send')
}
