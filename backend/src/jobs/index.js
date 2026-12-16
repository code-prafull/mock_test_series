import { jobs as runner } from './runner.js'
import { registerSweeps } from './sweeps.js'
import { logger } from '../config/logger.js'

/**
 * The application's job registry (PRD Phase 8 / 9.5).
 *
 * One runner instance is shared process-wide, so starting it twice is a no-op
 * and shutting down drains whatever is still in flight. Registration happens
 * once, at import time; `startJobs()` only opens the schedule.
 *
 * Redis is not available in this environment, so these jobs run in the API
 * process instead of a separate BullMQ worker (see `runner.js` for what that
 * costs). Everything a worker would do is still done — it simply shares the
 * process with the HTTP server.
 */

let started = false

registerSweeps(runner)

/** Opens the schedules. Idempotent — safe to call from tests and boot alike. */
export function startJobs() {
  if (started) return runner
  started = true
  runner.start()
  logger.info({ jobs: runner.stats().registered }, 'Background jobs started')
  return runner
}

/**
 * Drains and stops. Called from the shutdown path *before* the database
 * disconnects, so an in-flight sweep still has somewhere to write.
 */
export async function stopJobs() {
  if (!started) return
  started = false
  const { abandoned } = await runner.stop()
  logger.info({ abandoned }, 'Background jobs stopped')
}

export { runner as jobs }
export default startJobs
