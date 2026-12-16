/**
 * Job runner unit tests (PRD Phase 8 / 9.5 — retries, controlled
 * concurrency, idempotent processing).
 *
 * Run with:  npm run test:jobs     (no server or database needed)
 *
 * Pure Node, no test framework — same convention as the API suites.
 */

import { JobRunner } from '../src/jobs/runner.js'

let passed = 0
let failed = 0

function check(name, ok, detail = '') {
  if (ok) {
    passed += 1
    console.log(`  ok   ${name}`)
  } else {
    failed += 1
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`)
  }
}

/** Quiet logger so the suite's output stays readable. */
const quiet = {
  debug() {},
  info() {},
  warn() {},
  error() {},
  child() {
    return this
  },
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/* ------------------------------------------------------------------ */
/* Registration                                                        */
/* ------------------------------------------------------------------ */

async function testRegistration() {
  console.log('\n[registration]')
  const jobs = new JobRunner({ logger: quiet })

  jobs.register('a', async () => {})
  check('registering twice is rejected',
    (() => {
      try {
        jobs.register('a', async () => {})
        return false
      } catch {
        return true
      }
    })())

  check('a non-function handler is rejected',
    (() => {
      try {
        jobs.register('bad', 'not a function')
        return false
      } catch {
        return true
      }
    })())

  check('enqueueing an unknown job is rejected',
    (() => {
      try {
        jobs.enqueue('nope', {})
        return false
      } catch {
        return true
      }
    })())

  check('registered jobs are listed in stats',
    jobs.stats().registered.includes('a'),
    JSON.stringify(jobs.stats().registered))
}

/* ------------------------------------------------------------------ */
/* Execution and retries                                               */
/* ------------------------------------------------------------------ */

async function testExecution() {
  console.log('\n[execution]')
  const jobs = new JobRunner({ logger: quiet })
  const seen = []

  jobs.register('run', async (payload, ctx) => {
    seen.push({ ...payload, attempt: ctx.attempt })
  })
  jobs.start()
  jobs.enqueue('run', { n: 1 }, { jobId: 'j1' })

  await wait(120)
  check('a queued job runs', seen.length === 1, `saw ${seen.length}`)
  check('the handler receives its payload', seen[0]?.n === 1, JSON.stringify(seen[0]))
  check('the first attempt is numbered 1', seen[0]?.attempt === 1, String(seen[0]?.attempt))

  const stats = jobs.stats()
  check('successes are counted', stats.succeeded === 1, JSON.stringify(stats))
  await jobs.stop()
}

async function testRetries() {
  console.log('\n[retries]')

  // Fails twice, then succeeds — should be retried, not dropped.
  const flaky = new JobRunner({ logger: quiet })
  let flakyRuns = 0
  flaky.register('flaky', async () => {
    flakyRuns += 1
    if (flakyRuns < 3) throw new Error('transient')
  }, { maxAttempts: 5, backoffMs: 10 })
  flaky.start()
  flaky.enqueue('flaky', {}, { jobId: 'f1' })

  await wait(400)
  check('a transient failure is retried until it succeeds',
    flakyRuns === 3, `ran ${flakyRuns} times`)
  check('the retry is counted', flaky.stats().retried === 2,
    JSON.stringify(flaky.stats()))
  await flaky.stop()

  // Always fails — should stop at maxAttempts.
  const doomed = new JobRunner({ logger: quiet })
  let doomedRuns = 0
  doomed.register('doomed', async () => {
    doomedRuns += 1
    throw new Error('always')
  }, { maxAttempts: 3, backoffMs: 10 })
  doomed.start()
  doomed.enqueue('doomed', {}, { jobId: 'd1' })

  await wait(400)
  check('a permanent failure stops at maxAttempts',
    doomedRuns === 3, `ran ${doomedRuns} times`)
  check('the permanent failure is counted', doomed.stats().failed === 1,
    JSON.stringify(doomed.stats()))
  await doomed.stop()
}

/* ------------------------------------------------------------------ */
/* Idempotency (PRD 9.5)                                               */
/* ------------------------------------------------------------------ */

async function testIdempotency() {
  console.log('\n[idempotency]')
  const jobs = new JobRunner({ logger: quiet })
  let runs = 0

  jobs.register('slow', async () => {
    runs += 1
    await wait(150)
  }, { concurrency: 1 })
  jobs.start()

  const first = jobs.enqueue('slow', {}, { jobId: 'same' })
  const second = jobs.enqueue('slow', {}, { jobId: 'same' })
  const third = jobs.enqueue('slow', {}, { jobId: 'same' })

  check('the first enqueue is accepted', first === true)
  check('a duplicate jobId while pending/running is dropped',
    second === false && third === false,
    `${first} ${second} ${third}`)

  await wait(400)
  check('the duplicated job only ran once', runs === 1, `ran ${runs}`)
  check('dedupes are counted', jobs.stats().deduped === 2,
    JSON.stringify(jobs.stats()))

  // Once finished, the same id may be enqueued again (a later occurrence).
  const again = jobs.enqueue('slow', {}, { jobId: 'same' })
  await wait(300)
  check('a finished jobId can be reused for a later run', again === true && runs === 2,
    `again=${again} runs=${runs}`)

  await jobs.stop()
}

/* ------------------------------------------------------------------ */
/* Controlled concurrency (PRD 9.5)                                    */
/* ------------------------------------------------------------------ */

async function testConcurrency() {
  console.log('\n[concurrency]')
  const jobs = new JobRunner({ concurrency: 2, logger: quiet })
  let live = 0
  let peak = 0

  jobs.register('track', async () => {
    live += 1
    peak = Math.max(peak, live)
    await wait(80)
    live -= 1
  })
  jobs.start()

  for (let i = 0; i < 6; i += 1) jobs.enqueue('track', { i })
  await wait(700)

  check('global concurrency never exceeds the limit',
    peak <= 2, `peak was ${peak}`)
  check('every job still ran', jobs.stats().succeeded === 6,
    JSON.stringify(jobs.stats()))
  await jobs.stop()
}

/* ------------------------------------------------------------------ */
/* Repeating schedule                                                  */
/* ------------------------------------------------------------------ */

async function testRepeat() {
  console.log('\n[repeating]')
  const jobs = new JobRunner({ logger: quiet })
  let ticks = 0

  jobs.register('tick', async () => {
    ticks += 1
  }, { repeatEveryMs: 60 })
  jobs.start()

  await wait(320)
  check('a repeating job fires more than once', ticks >= 3, `fired ${ticks}`)

  const during = ticks
  await jobs.stop()
  await wait(200)
  check('stop() halts the schedule', ticks === during,
    `was ${during}, now ${ticks}`)
}

/* ------------------------------------------------------------------ */
/* Shutdown                                                            */
/* ------------------------------------------------------------------ */

async function testShutdown() {
  console.log('\n[shutdown]')
  const jobs = new JobRunner({ logger: quiet })
  let finished = false

  jobs.register('long', async () => {
    await wait(200)
    finished = true
  })
  jobs.start()
  jobs.enqueue('long', {})

  await wait(60)
  const result = await jobs.stop({ timeoutMs: 2_000 })

  check('stop() drains in-flight work', finished === true)
  check('nothing was abandoned', result.abandoned === 0,
    JSON.stringify(result))

  // A job queued after shutdown must not run.
  let ranAfterStop = false
  jobs.register('late', async () => {
    ranAfterStop = true
  })
  jobs.enqueue('late', {})
  await wait(150)
  check('work queued after stop() does not run', ranAfterStop === false)
}

/* ------------------------------------------------------------------ */

async function main() {
  await testRegistration()
  await testExecution()
  await testRetries()
  await testIdempotency()
  await testConcurrency()
  await testRepeat()
  await testShutdown()

  console.log(`\n${passed} passed, ${failed} failed`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
