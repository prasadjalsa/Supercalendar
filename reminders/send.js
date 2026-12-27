/**
 * Reminder sender script — Phase 1D
 *
 * Runs as a GitHub Actions cron job. Queries Firestore for ReminderJob
 * documents where fireAt <= now and sentAt == null, sends an FCM data
 * message to the user's registered devices, and sets sentAt.
 *
 * Placeholder for Phase 1D. The full implementation is added when FCM
 * and ReminderJob documents are wired up.
 */

console.log('SuperCalendar reminder script — Phase 1D not yet implemented.')
