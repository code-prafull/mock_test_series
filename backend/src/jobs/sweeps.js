import { completeExpiredExams } from '../modules/exams/exam.service.js'
import { finaliseExpiredAttempts } from '../modules/attempts/attempt.service.js'

/**
 * Scheduled reconciliation (PRD 9.5 "background reconciliation").
 *
 * Two things rot if nobody is watching:
 *
 *   - an examination whose `endTime` passed but was never clicked "complete"
 *     stays LIVE forever, so the invigilator keeps seeing a running room;
 *   - an attempt whose deadline passed with the student absent stays
 *     IN_PROGRESS forever, because the lazy finalisation only runs when that
 *     student next touches the paper.
 *
 * Both sweeps are therefore *safety nets*, not authorities. Every request
 * still validates its own deadline (PRD 8.10) and `transition()` still guards
 * every manual status change — if a sweep never runs, nothing becomes wrong,
 * it only becomes slower to be noticed.
 *
 * Both are deliberately idempotent: the status guard in each write means a
 * second pass over rows the first pass already closed finds nothing to do.
 */

/** How often the room is checked. Short enough that a closed paper is never
 *  visibly stale for long; long enough that two indexed queries per tick are
 *  uninteresting. */
export const SWEEP_INTERVAL_MS = 30_000

/** Names are exported so tests and the health endpoint can refer to them
 *  without duplicating the literal. */
export const EXAM_SWEEP = 'examLifecycle'
export const ATTEMPT_SWEEP = 'attemptExpiry'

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

  return jobs
}

export default registerSweeps
