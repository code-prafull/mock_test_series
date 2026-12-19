import { completeExpiredExams } from '../modules/exams/exam.service.js'
import { finaliseExpiredAttempts } from '../modules/attempts/attempt.service.js'
import { sendUpcomingReminders } from '../modules/notifications/notification.service.js'
import { pruneAuditLogs, AUDIT_RETENTION_DAYS } from '../modules/audit/audit.service.js'

/**
 * Scheduled reconciliation (PRD 9.5 "background reconciliation").
 *
 * Three things rot if nobody is watching:
 *
 *   - an examination whose `endTime` passed but was never clicked "complete"
 *     stays LIVE forever, so the invigilator keeps seeing a running room;
 *   - an attempt whose deadline passed with the student absent stays
 *     IN_PROGRESS forever, because the lazy finalisation only runs when that
 *     student next touches the paper;
 *   - a paper about to open stays silent, because nobody is sitting there
 *     refreshing the page to notice the status change (PRD 8.15).
 *
 * All three sweeps are therefore *safety nets*, not authorities. Every request
 * still validates its own deadline (PRD 8.10) and `transition()` still guards
 * every manual status change — if a sweep never runs, nothing becomes wrong,
 * it only becomes slower to be noticed.
 *
 * All are deliberately idempotent: the status guard in each write means a
 * second pass over rows the first pass already closed finds nothing to do,
 * and the reminder's `reminderSentAt` claim means a second pass has nothing
 * left to announce.
 */

/** How often the room is checked. Short enough that a closed paper is never
 *  visibly stale for long; long enough that two indexed queries per tick are
 *  uninteresting. */
export const SWEEP_INTERVAL_MS = 30_000

/** Names are exported so tests and the health endpoint can refer to them
 *  without duplicating the literal. */
export const EXAM_SWEEP = 'examLifecycle'
export const ATTEMPT_SWEEP = 'attemptExpiry'
export const REMINDER_SWEEP = 'upcomingReminders'
export const AUDIT_SWEEP = 'auditRetention'

/**
 * Registers the sweeps on a runner. Kept separate from the runner itself so
 * a test can drive one sweep directly without starting any timers.
 */
export function registerSweeps(jobs) {
  jobs.register(
    EXAM_SWEEP,
    async (_payload, { log }) => {
      const completed = await completeExpiredExams()
      // Only worth a line when something actually moved — a quiet tick is the
      // normal case and should not drown the log.
      if (completed.length > 0) {
        log.info(
          { count: completed.length, exams: completed.map((e) => e.title) },
          'Auto-completed examinations past their end time',
        )
      }
      return { completed: completed.length }
    },
    { repeatEveryMs: SWEEP_INTERVAL_MS, maxAttempts: 3, backoffMs: 2_000 },
  )

  jobs.register(
    ATTEMPT_SWEEP,
    async (_payload, { log }) => {
      const { scanned, closed } = await finaliseExpiredAttempts()
      if (closed > 0) {
        log.info({ scanned, closed }, 'Auto-submitted attempts past their deadline')
      }
      return { scanned, closed }
    },
    { repeatEveryMs: SWEEP_INTERVAL_MS, maxAttempts: 3, backoffMs: 2_000 },
  )

  // Same cadence as the other sweeps. The reminder window is only 15 minutes
  // wide by default, so a slow tick would mean a student is told about a
  // paper that has already opened — and the `reminderSentAt` claim inside
  // makes the extra ticks free rather than noisy.
  jobs.register(
    REMINDER_SWEEP,
    async (_payload, { log }) => {
      const { due, reminded } = await sendUpcomingReminders()
      if (reminded > 0) {
        log.info({ due, reminded }, 'Reminded students about upcoming examinations')
      }
      return { due, reminded }
    },
    { repeatEveryMs: SWEEP_INTERVAL_MS, maxAttempts: 3, backoffMs: 2_000 },
  )

  // The audit trail keeps a week, not a year: an entry nobody will read again
  // is storage, and a growing log buries the one an investigator wants. Hourly
  // is more than enough — the window only moves once a day, and a quiet pass
  // deletes nothing.
  jobs.register(
    AUDIT_SWEEP,
    async (_payload, { log }) => {
      const { cutoff, removed } = await pruneAuditLogs()
      if (removed > 0) {
        log.info({ removed, cutoff, retentionDays: AUDIT_RETENTION_DAYS }, 'Pruned audit entries past the retention window')
      }
      return { removed, cutoff }
    },
    { repeatEveryMs: 60 * 60 * 1000, maxAttempts: 3, backoffMs: 2_000 },
  )

  return jobs
}

export default registerSweeps
