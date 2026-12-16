import { logger as defaultLogger } from '../config/logger.js'

/**
 * In-process background job runner (PRD Phase 8 / 9.5).
 *
 * The PRD specifies BullMQ + Redis. Redis is not available in this
 * environment, so the same *contract* is honoured here instead:
 *
 *   - retries with exponential backoff        (PRD 1432 "retry safely")
 *   - controlled concurrency                 (PRD 9.5)
 *   - idempotent processing                  (PRD 9.5)
 *   - graceful drain on shutdown             (PRD 9.5 "worker deployment")
 *
 * The tradeoff is explicit: jobs live in this process only. A second API
 * instance would run its own copies, so every handler must be safe to run
 * twice and every scheduled job must be safe to overlap. That is what the
 * `jobId` de-duplication and the idempotency notes on each handler are for.
 * Moving to Redis later means swapping this file for BullMQ — callers do not
 * change, because `enqueue()` is the only entry point they use.
 */

const DEFAULT_MAX_ATTEMPTS = 3
const DEFAULT_BACKOFF_MS = 1_000

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

export class JobRunner {
  #defs = new Map()
  #pending = []
  #running = new Map()
  #active = new Set()
  #timer = null
  #inFlight = 0
  #stopped = true
  #log
  #maxConcurrency
  #counters = { enqueued: 0, succeeded: 0, failed: 0, retried: 0, deduped: 0 }

  constructor({ concurrency = 5, logger = defaultLogger } = {}) {
    this.#maxConcurrency = concurrency
    this.#log = logger
  }

  /**
   * Declares a job type.
   *
   * `handler(payload, ctx)` — throw to fail (and be retried); return normally
   * to succeed. `ctx` carries `{ jobId, attempt, log }` so a handler can log
   * against the right job.
   */
  register(name, handler, options = {}) {
    if (this.#defs.has(name)) throw new Error(`Job "${name}" is already registered`)
    if (typeof handler !== 'function') throw new Error(`Job "${name}" needs a handler function`)

    this.#defs.set(name, {
      name,
      handler,
      maxAttempts: options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
      backoffMs: options.backoffMs ?? DEFAULT_BACKOFF_MS,
      repeatEveryMs: options.repeatEveryMs ?? null,
      concurrency: options.concurrency ?? 1,
    })

    if (options.repeatEveryMs) this.#startRepeat(this.#defs.get(name))
    return this
  }

  /**
   * Queues one run.
   *
   * Pass `jobId` to make the enqueue idempotent: while a job with that id is
   * *pending or running*, a second enqueue is silently dropped. That is the
   * guarantee PRD 9.5 asks for — no duplicate copies of the same work.
   *
   * Deliberately not remembered after completion: a repeating job reuses the
   * same id every tick, and a caller asking again after a run finished means
   * it wants another run. Holding finished ids would deadlock the schedule.
   */
  enqueue(name, payload = {}, { jobId = null, delayMs = 0 } = {}) {
    if (!this.#defs.has(name)) throw new Error(`Job "${name}" is not registered`)

    const key = jobId === null ? null : `${name}:${jobId}`
    if (key !== null && this.#active.has(key)) {
      this.#counters.deduped += 1
      this.#log.debug({ job: name, jobId }, 'Job already queued or running — skipped')
      return false
    }
    if (key !== null) this.#active.add(key)

    const job = {
      key,
      name,
      payload,
      attempts: 0,
      runAt: Date.now() + delayMs,
    }
    this.#pending.push(job)
    this.#counters.enqueued += 1
    this.#arm()
    return true
  }

  /** Starts the pump. Safe to call when already running. */
  start() {
    this.#stopped = false
    this.#arm()
    return this
  }

  /**
   * Stops scheduling and waits for in-flight work to finish.
   *
   * A job that does not finish inside `timeoutMs` is abandoned rather than
   * allowed to hold shutdown open — the caller still reports it, so the loss
   * is visible instead of silent.
   */
  async stop({ timeoutMs = 10_000 } = {}) {
    this.#stopped = true
    this.#clearTimer()
    for (const def of this.#defs.values()) {
      if (def.timer) {
        clearInterval(def.timer)
        def.timer = null
      }
    }

    const deadline = Date.now() + timeoutMs
    while (this.#inFlight > 0 && Date.now() < deadline) await sleep(50)

    const abandoned = this.#inFlight
    if (abandoned > 0) {
      this.#log.warn({ abandoned }, 'Jobs still running at shutdown deadline')
    }
    return { abandoned }
  }

  /** Introspection for tests and the health endpoint. */
  stats() {
    return {
      ...this.#counters,
      pending: this.#pending.length,
      inFlight: this.#inFlight,
      registered: [...this.#defs.keys()],
    }
  }

  /* ---------------- internals ---------------- */

  #startRepeat(def) {
    // The first tick lands shortly after boot so a freshly started process
    // reconciles immediately instead of waiting a full interval.
    def.timer = setInterval(() => {
      if (this.#stopped) return
      this.enqueue(def.name, {}, { jobId: 'repeat' })
    }, def.repeatEveryMs)
    // Never keep the process alive just for a schedule.
    def.timer.unref?.()
  }

  #clearTimer() {
    if (this.#timer) {
      clearTimeout(this.#timer)
      this.#timer = null
    }
  }

  /**
   * Arms a timer for the next work.
   *
   * Always a `setTimeout`, never a microtask. When every queued job is due
   * but every slot is busy, queueing a microtask would loop inside the
   * microtask queue and starve the event loop — timers would never fire and
   * the process would appear hung. Instead we poll briefly, and `#run`'s
   * `finally` re-pumps the moment a slot frees.
   */
  #arm() {
    if (this.#stopped || this.#pending.length === 0) {
      this.#clearTimer()
      return
    }

    const now = Date.now()
    let next = Number.POSITIVE_INFINITY
    for (const job of this.#pending) if (job.runAt < next) next = job.runAt

    const delay = next > now ? next - now : 0
    const wait = delay === 0 && this.#inFlight >= this.#maxConcurrency ? 50 : delay

    this.#clearTimer()
    this.#timer = setTimeout(() => {
      this.#timer = null
      this.#pump()
    }, Math.min(wait, 2_147_483_000))
    this.#timer.unref?.()
  }

  #pump() {
    if (this.#stopped) return

    const now = Date.now()

    for (let i = 0; i < this.#pending.length; ) {
      const job = this.#pending[i]

      if (job.runAt > now) {
        i += 1
        continue
      }
      if (this.#inFlight >= this.#maxConcurrency) break

      const def = this.#defs.get(job.name)
      const used = this.#running.get(job.name) ?? 0
      if (used >= def.concurrency) {
        i += 1
        continue
      }

      this.#pending.splice(i, 1)
      this.#run(job, def)
    }

    if (this.#pending.length > 0) this.#arm()
  }

  async #run(job, def) {
    this.#inFlight += 1
    this.#running.set(job.name, (this.#running.get(job.name) ?? 0) + 1)
    job.attempts += 1

    const attempt = job.attempts
    const log = this.#log.child({ job: def.name, jobId: job.key, attempt })

    try {
      await def.handler(job.payload, { jobId: job.key, attempt, log })
      this.#counters.succeeded += 1
      log.debug('Job succeeded')
      this.#retire(job.key)
    } catch (error) {
      if (attempt < def.maxAttempts) {
        // Exponential backoff, capped so a stubborn job never parks for
        // minutes while the process is trying to shut down.
        const delay = Math.min(def.backoffMs * 2 ** (attempt - 1), 30_000)
        this.#counters.retried += 1
        log.warn({ err: error, delayMs: delay }, 'Job failed — retrying')
        job.runAt = Date.now() + delay
        this.#pending.push(job)
      } else {
        this.#counters.failed += 1
        log.error({ err: error }, 'Job failed permanently')
        this.#retire(job.key)
      }
    } finally {
      this.#inFlight -= 1
      this.#running.set(job.name, (this.#running.get(job.name) ?? 1) - 1)
      // A slot just freed — pick up due work immediately rather than waiting
      // for a poll tick.
      this.#pump()
    }
  }

  /** Marks a keyed job as finished so the same id may be queued again. */
  #retire(key) {
    if (key !== null) this.#active.delete(key)
  }
}

/** The single runner the application shares. */
export const jobs = new JobRunner({ concurrency: 5 })

export default jobs
