import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'

import { attemptsApi } from '../../services/api/attempts.api'
import { useCountdown } from '../../hooks/useCountdown'
import { useAuth } from '../../hooks/useAuth'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { setServerOffset } from '../../utils/serverTime'
import { cx } from '../../utils/cx'
import { Badge, Button, Card, CardBody, FullPageLoader, Modal } from '../../components/ui'
import { describeApiError } from '../../services/apiError'
import { QuestionPalette } from './QuestionPalette'
import { summarise } from './questionStatus'

const DIFFICULTY_TONE = { EASY: 'emerald', MEDIUM: 'sky', HARD: 'amber' }

/**
 * How many times a candidate may leave the paper before it submits itself.
 * The count is enforced by the browser for the warning, and recorded by the
 * server for the invigilator — neither trusts the other's tally.
 */
const MAX_TAB_SWITCHES = 3

/** Combinations that would copy, print or expose the paper. */
const BLOCKED_COMBOS = ['c', 'v', 'x', 'u', 'p', 's']

/** Codes where the student should be told plainly that the attempt is over. */
const FINAL_CODES = new Set([
  'ATTEMPT_EXPIRED',
  'ATTEMPT_ALREADY_COMPLETED',
  'ATTEMPT_CLOSED',
  'EXAM_NOT_AVAILABLE',
])

/**
 * Student examination interface (PRD 8.9).
 *
 * Rendered outside the dashboard shell on purpose — an exam should have no
 * sidebar, no nav links and nothing to click away to.
 *
 * Timing is presentation only: the countdown compares against the
 * offset-corrected clock, and every write is re-validated by the server
 * against its own `expiresAt` (PRD 8.10).
 */
export function ExamAttemptPage() {
  const { examId } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  useDocumentTitle('Examination')

  /* ---------------- session ---------------- */
  const [session, setSession] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [phase, setPhase] = useState('loading') // loading | running | finished
  const [finished, setFinished] = useState(null)
  const [finishError, setFinishError] = useState(null)

  /* ---------------- navigation ---------------- */
  const [index, setIndex] = useState(0)
  const [visited, setVisited] = useState(() => new Set())
  const [answers, setAnswers] = useState({})

  /* ---------------- pending-answer queue ---------------- */
  const queueRef = useRef(new Map())
  const chainRef = useRef(Promise.resolve())
  const [pendingCount, setPendingCount] = useState(0)
  const [inFlight, setInFlight] = useState(false)
  const [saveStates, setSaveStates] = useState({})
  const [lastSavedAt, setLastSavedAt] = useState(null)

  /* ---------------- submission ---------------- */
  const [submitOpen, setSubmitOpen] = useState(false)
  const [check, setCheck] = useState({ state: 'idle', remaining: 0 })
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState(null)

  /* ---------------- proctoring ---------------- */
  const [switches, setSwitches] = useState(0)
  const [leaveOpen, setLeaveOpen] = useState(false)
  const [blockNotice, setBlockNotice] = useState(null)
  const switchesRef = useRef(0)
  const lastLeaveRef = useRef(0)
  const lastReportRef = useRef({})
  /** Latest `recordLeave`, so listeners registered once never go stale. */
  const proctorRef = useRef(null)
  /** Same idea for the fire-and-forget reporter used by the blockers. */
  const reportRef = useRef(null)

  const attemptId = session?.attempt?.id ?? null
  const exam = session?.exam ?? null
  const questions = session?.questions ?? []
  const question = questions[index] ?? null
  const answer = question ? (answers[question.id] ?? {}) : {}

  const hasSaveError = Object.values(saveStates).some((state) => state === 'error')
  const isSaving = inFlight || pendingCount > 0
  const summary = summarise(questions, answers)

  /* ---------------- enter the examination ---------------- */

  useEffect(() => {
    let cancelled = false

    async function enter() {
      try {
        const payload = await attemptsApi.start(examId)
        if (cancelled) return
        setServerOffset(payload.serverEpoch)
        setSession(payload)
        setAnswers(payload.answers ?? {})
        setIndex(0)
        // A reload must not hand back a clean slate — the server's tally is
        // the one that counts.
        switchesRef.current = payload.attempt?.tabSwitches ?? 0
        setSwitches(switchesRef.current)
        setVisited(() => new Set(payload.questions?.[0]?.id ? [payload.questions[0].id] : []))
        setPhase('running')
      } catch (caught) {
        if (!cancelled) setLoadError(caught)
      }
    }

    enter()
    return () => {
      cancelled = true
    }
  }, [examId])

  /* ---------------- answer persistence ---------------- */

  /**
   * Drains the pending queue one request at a time.
   *
   * Requests are chained rather than fired in parallel so a retry after a
   * network drop replays answers in order, and the newest payload for a
   * question always wins. A payload that fails is parked back on the queue —
   * an answer is never dropped silently.
   */
  const flushQueue = useCallback(() => {
    const run = chainRef.current.then(async () => {
      let ok = true
      if (queueRef.current.size > 0) setInFlight(true)

      while (queueRef.current.size > 0) {
        const [questionId, payload] = queueRef.current.entries().next().value
        queueRef.current.delete(questionId)

        setSaveStates((prev) => ({ ...prev, [questionId]: 'saving' }))
        try {
          await attemptsApi.saveAnswer(attemptId, questionId, payload)
          setSaveStates((prev) => ({ ...prev, [questionId]: 'saved' }))
          setLastSavedAt(new Date().toISOString())
        } catch {
          // Keep it unless a newer payload already replaced it.
          if (!queueRef.current.has(questionId)) queueRef.current.set(questionId, payload)
          setSaveStates((prev) => ({ ...prev, [questionId]: 'error' }))
          ok = false
          break
        }
      }

      setPendingCount(queueRef.current.size)
      setInFlight(false)
      return { ok, remaining: queueRef.current.size }
    })

    chainRef.current = run.catch(() => ({ ok: false, remaining: queueRef.current.size }))
    return run
  }, [attemptId])

  const enqueue = useCallback(
    (questionId, payload) => {
      queueRef.current.set(questionId, payload)
      setPendingCount(queueRef.current.size)
      flushQueue()
    },
    [flushQueue],
  )

  // Anything still queued when the connection returns gets another chance.
  useEffect(() => {
    const onOnline = () => {
      if (queueRef.current.size > 0) flushQueue()
    }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [flushQueue])

  // Never let a tab close silently swallow an unsaved answer.
  useEffect(() => {
    if (phase !== 'running' || (!isSaving && !hasSaveError)) return undefined
    const handler = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [phase, isSaving, hasSaveError])

  /* ---------------- proctoring ---------------- */

  /** Fire-and-forget: proctoring must never interrupt the examination. */
  function reportToServer(type) {
    if (!attemptId) return
    const now = Date.now()
    if (now - (lastReportRef.current[type] ?? 0) < 1000) return
    lastReportRef.current[type] = now
    attemptsApi.reportViolation(attemptId, { type }).catch(() => {})
  }

  /**
   * The candidate left the paper — another tab, another window, minimize.
   *
   * One physical switch usually fires two events (`blur` then
   * `visibilitychange`), so a single throttle keeps them one warning. The
   * third warning submits the paper instead of warning again.
   */
  function recordLeave(type) {
    if (phase !== 'running' || !attemptId) return

    const now = Date.now()
    if (now - lastLeaveRef.current < 1000) return
    lastLeaveRef.current = now

    const count = switchesRef.current + 1
    switchesRef.current = count
    setSwitches(count)
    reportToServer(type)

    if (count >= MAX_TAB_SWITCHES) {
      setLeaveOpen(false)
      // Answers first: whatever is queued still fits inside the deadline.
      flushQueue().then(() => finalise('screen'))
      return
    }
    setLeaveOpen(true)
  }

  /** Listeners are registered once; the refs keep their handlers current. */
  useEffect(() => {
    proctorRef.current = recordLeave
    reportRef.current = reportToServer
  })

  // Leaving the paper, whichever way it happens.
  useEffect(() => {
    if (phase !== 'running' || !attemptId) return undefined

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') proctorRef.current?.('TAB_SWITCH')
    }
    const onBlur = () => proctorRef.current?.('WINDOW_BLUR')

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', onBlur)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('blur', onBlur)
    }
  }, [phase, attemptId])

  /**
   * The paper cannot be copied out: clipboard events, the context menu and
   * the shortcuts that print, save or reveal the source are all inert.
   */
  useEffect(() => {
    if (phase !== 'running') return undefined

    const block = (message, type) => (event) => {
      event.preventDefault()
      reportRef.current?.(type)
      setBlockNotice(message)
    }

    const onKey = (event) => {
      const key = (event.key || '').toLowerCase()
      const mod = event.ctrlKey || event.metaKey
      const combo = mod && !event.altKey && BLOCKED_COMBOS.includes(key)
      const devTools =
        key === 'f12' || (mod && event.shiftKey && ['i', 'j', 'c'].includes(key))
      if (!combo && !devTools) return
      event.preventDefault()
      reportRef.current?.('SHORTCUT_BLOCKED')
      setBlockNotice('Copying, printing and page shortcuts are disabled during the examination.')
    }

    const onCopy = block('Copying is disabled during the examination.', 'COPY_BLOCKED')
    const onCut = block('Cutting is disabled during the examination.', 'COPY_BLOCKED')
    const onPaste = block('Pasting is disabled during the examination.', 'PASTE_BLOCKED')
    const onContextMenu = block(
      'The context menu is disabled during the examination.',
      'SHORTCUT_BLOCKED',
    )

    document.addEventListener('copy', onCopy)
    document.addEventListener('cut', onCut)
    document.addEventListener('paste', onPaste)
    document.addEventListener('contextmenu', onContextMenu)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('copy', onCopy)
      document.removeEventListener('cut', onCut)
      document.removeEventListener('paste', onPaste)
      document.removeEventListener('contextmenu', onContextMenu)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [phase])

  // The blocked-action notice explains itself and then gets out of the way.
  useEffect(() => {
    if (!blockNotice) return undefined
    const timer = setTimeout(() => setBlockNotice(null), 2500)
    return () => clearTimeout(timer)
  }, [blockNotice])

  /* ---------------- actions ---------------- */

  function goTo(nextIndex) {
    if (!questions.length) return
    const clamped = Math.min(Math.max(nextIndex, 0), questions.length - 1)
    setIndex(clamped)
    const target = questions[clamped]?.id
    if (target) setVisited((prev) => (prev.has(target) ? prev : new Set(prev).add(target)))
  }

  function selectOption(optionId) {
    if (!question) return
    const next = { ...answer, selectedOptionId: optionId }
    setAnswers((prev) => ({ ...prev, [question.id]: next }))
    enqueue(question.id, {
      selectedOptionId: optionId,
      isMarkedForReview: Boolean(next.isMarkedForReview),
    })
  }

  function toggleMark() {
    if (!question) return
    const next = { ...answer, isMarkedForReview: !answer.isMarkedForReview }
    setAnswers((prev) => ({ ...prev, [question.id]: next }))
    enqueue(question.id, {
      selectedOptionId: next.selectedOptionId ?? null,
      isMarkedForReview: Boolean(next.isMarkedForReview),
    })
  }

  /**
   * Atomically finalise the attempt.
   * `target` decides where a failure surfaces: the confirmation dialog when
   * the student chose to submit, or the finished screen when the deadline
   * fired on its own (in which case there is no dialog left to show).
   */
  async function finalise(target = 'modal') {
    setSubmitError(null)
    setFinishError(null)
    setSubmitting(true)
    try {
      const result = await attemptsApi.submit(attemptId, {})
      setFinished(result)
      setSubmitOpen(false)
      setPhase('finished')
    } catch (caught) {
      const message = describeApiError(
        caught,
        'Submission failed — your answers are still saved.',
      )
      if (target === 'screen') {
        setFinishError(message)
        setSubmitOpen(false)
        setPhase('finished')
      } else {
        setSubmitError(message)
      }
    } finally {
      setSubmitting(false)
    }
  }

  /** PRD 8.10 — the deadline is enforced server-side; this just reacts to it. */
  async function handleExpire() {
    if (phase !== 'running' || !attemptId) return
    // Best effort: a queued answer that still fits inside the deadline is
    // worth one round trip. Past it, the server rejects and parks it.
    await flushQueue()
    await finalise('screen')
  }

  const timer = useCountdown(exam ? Date.parse(session.attempt.expiresAt) : null, {
    onExpire: handleExpire,
  })

  /** Opens the confirmation only after pending answers have been verified. */
  async function openSubmit() {
    setSubmitError(null)
    setSubmitOpen(true)
    setCheck({ state: 'checking', remaining: 0 })
    const result = await flushQueue()
    setCheck({
      state: result.ok ? 'ready' : 'incomplete',
      remaining: result.remaining,
    })
  }

  async function recheck() {
    setCheck({ state: 'checking', remaining: 0 })
    const result = await flushQueue()
    setCheck({
      state: result.ok ? 'ready' : 'incomplete',
      remaining: result.remaining,
    })
  }

  function closeSubmit() {
    if (submitting) return
    setSubmitOpen(false)
    setSubmitError(null)
  }

  /* ---------------- screens ---------------- */

  if (phase === 'loading' && !loadError) return <FullPageLoader label="Entering examination…" />

  if (loadError) {
    const final = FINAL_CODES.has(loadError.code)
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <Card className="w-full max-w-md">
          <CardBody className="space-y-4 text-center">
            <div className="text-4xl" aria-hidden="true">
              {final ? '⏳' : '⚠️'}
            </div>
            <h1 className="text-lg font-semibold text-slate-900">
              {final ? 'This examination is closed' : 'Could not enter the examination'}
            </h1>
            <p className="text-sm text-slate-600">{loadError.message}</p>
            <Button className="w-full" onClick={() => navigate('/student/exams')}>
              Back to examinations
            </Button>
          </CardBody>
        </Card>
      </div>
    )
  }

  if (phase === 'finished') {
    const expired = finished?.attempt?.status === 'EXPIRED'
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <Card className="w-full max-w-lg">
          <CardBody className="space-y-5 text-center">
            <div className="text-5xl" aria-hidden="true">
              {expired ? '⏰' : '✅'}
            </div>
            <div>
              <h1 className="text-xl font-semibold text-slate-900">
                {expired ? 'Time was up' : 'Examination submitted'}
              </h1>
              <p className="mt-1.5 text-sm text-slate-600">
                {expired
                  ? 'The deadline passed, so your answers were submitted automatically.'
                  : 'Your answers have been recorded. You cannot change them now.'}
              </p>
            </div>

            {(isSaving || hasSaveError) && (
              <p
                role="alert"
                className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800"
              >
                {hasSaveError
                  ? 'Some answers could not be saved before submission and may be missing.'
                  : 'Some answers were still saving as you submitted.'}
              </p>
            )}

            {finishError && (
              <p role="alert" className="text-sm text-rose-600">
                {finishError}
              </p>
            )}

            <dl className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-lg bg-slate-50 p-3">
                <dt className="text-xs text-slate-500">Answered</dt>
                <dd className="text-lg font-semibold text-slate-900">{summary.answered}</dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <dt className="text-xs text-slate-500">Not answered</dt>
                <dd className="text-lg font-semibold text-slate-900">{summary.unanswered}</dd>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <dt className="text-xs text-slate-500">Marked</dt>
                <dd className="text-lg font-semibold text-slate-900">{summary.marked}</dd>
              </div>
            </dl>

            {finishError && (
              <Button variant="secondary" className="w-full" loading={submitting} onClick={() => finalise('screen')}>
                Try submitting again
              </Button>
            )}

            <Button className="w-full" onClick={() => navigate('/student/exams')}>
              Back to examinations
            </Button>
          </CardBody>
        </Card>
      </div>
    )
  }

  if (!session || !question) return <FullPageLoader label="Loading questions…" />

  const isLast = index === questions.length - 1

  return (
    <div className="flex min-h-screen flex-col bg-slate-50">
      {/* ---------------- Header ---------------- */}
      <header className="sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-900">{exam.title}</p>
            <p className="truncate text-xs text-slate-500">
              {user?.name} · {user?.rollNumber ?? user?.email}
            </p>
          </div>

          <span
            className={cx(
              'rounded-lg px-3 py-1.5 text-lg font-semibold tabular-nums',
              timer.isLow ? 'bg-rose-50 text-rose-600' : 'bg-slate-100 text-slate-800',
            )}
            role="timer"
            aria-label="Time remaining"
            aria-live={timer.isLow ? 'polite' : 'off'}
          >
            {timer.display}
          </span>

          <span
            className={cx(
              'text-xs',
              hasSaveError ? 'text-rose-600' : isSaving ? 'text-amber-600' : 'text-emerald-600',
            )}
            role="status"
            aria-live="polite"
          >
            {hasSaveError
              ? 'Some answers not saved'
              : isSaving
                ? 'Saving…'
                : lastSavedAt
                  ? 'All answers saved'
                  : 'No changes yet'}
          </span>

          {switches > 0 && (
            <span
              className={cx(
                'rounded-lg px-2.5 py-1 text-xs font-semibold',
                switches >= MAX_TAB_SWITCHES - 1
                  ? 'bg-rose-50 text-rose-700'
                  : 'bg-amber-50 text-amber-700',
              )}
              role="status"
              aria-live="polite"
              aria-label="Tab switch warnings"
            >
              ⚠ {switches}/{MAX_TAB_SWITCHES} tab switches
            </span>
          )}

          <Button variant="danger" size="sm" onClick={openSubmit}>
            Submit examination
          </Button>
        </div>
      </header>

      {/* ---------------- Body ---------------- */}
      <div className="mx-auto grid w-full max-w-7xl flex-1 gap-4 px-4 py-5 sm:px-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <main className="space-y-4">
          <Card>
            <CardBody className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">
                  Question {question.number} of {questions.length}
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {question.subject && <Badge tone="slate">{question.subject}</Badge>}
                  <Badge tone={DIFFICULTY_TONE[question.difficulty] ?? 'slate'}>
                    {question.difficulty}
                  </Badge>
                  <Badge tone="indigo">
                    {question.marks} mark{question.marks === 1 ? '' : 's'}
                  </Badge>
                  {answer.selectedOptionId && <Badge tone="emerald">Answered</Badge>}
                </div>
              </div>

              <p className="whitespace-pre-wrap text-base leading-relaxed text-slate-900">
                {question.text}
              </p>

              {question.media?.url && (
                <img
                  src={question.media.url}
                  alt="Illustration for this question"
                  className="max-h-80 rounded-lg border border-slate-200 bg-white object-contain"
                />
              )}

              <fieldset className="space-y-2.5">
                <legend className="sr-only">Answer options</legend>
                {question.options.map((option) => {
                  const selected = answer.selectedOptionId === option.id
                  return (
                    <label
                      key={option.id}
                      className={cx(
                        'flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 transition-colors',
                        'focus-within:ring-2 focus-within:ring-indigo-500 focus-within:ring-offset-1',
                        selected
                          ? 'border-indigo-500 bg-indigo-50'
                          : 'border-slate-200 bg-white hover:border-slate-300',
                      )}
                    >
                      <input
                        type="radio"
                        name={`question-${question.id}`}
                        value={option.id}
                        checked={selected}
                        onChange={() => selectOption(option.id)}
                        className="mt-1 h-4 w-4 shrink-0 accent-indigo-600"
                      />
                      <span
                        aria-hidden="true"
                        className={cx(
                          'flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold',
                          selected ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600',
                        )}
                      >
                        {option.id}
                      </span>
                      <span className="min-w-0 flex-1 text-sm text-slate-800">
                        {option.text}
                        {option.media?.url && (
                          <img
                            src={option.media.url}
                            alt={`Option ${option.id}`}
                            className="mt-2 max-h-40 rounded border border-slate-200 bg-white object-contain"
                          />
                        )}
                      </span>
                    </label>
                  )
                })}
              </fieldset>

              {!answer.selectedOptionId && (
                <p className="text-xs text-rose-500">You have not answered this question yet.</p>
              )}
            </CardBody>
          </Card>

          {/* ---------------- Navigation ---------------- */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              variant="secondary"
              disabled={index === 0}
              onClick={() => goTo(index - 1)}
            >
              ← Previous
            </Button>

            <Button
              variant={answer.isMarkedForReview ? 'primary' : 'secondary'}
              onClick={toggleMark}
              aria-pressed={Boolean(answer.isMarkedForReview)}
            >
              {answer.isMarkedForReview ? '✓ Marked for review' : 'Mark for review'}
            </Button>

            <Button variant="secondary" disabled={isLast} onClick={() => goTo(index + 1)}>
              Next →
            </Button>
          </div>
        </main>

        {/* ---------------- Palette ---------------- */}
        <aside className="space-y-4 lg:sticky lg:top-24 lg:self-start">
          <Card>
            <CardBody>
              <QuestionPalette
                questions={questions}
                answers={answers}
                visited={visited}
                current={index}
                onSelect={goTo}
              />
            </CardBody>
          </Card>

          <Card>
            <CardBody className="space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Progress
              </h2>
              <div className="grid grid-cols-3 gap-2 text-center text-sm">
                <div>
                  <p className="text-lg font-semibold text-emerald-600">{summary.answered}</p>
                  <p className="text-xs text-slate-500">Answered</p>
                </div>
                <div>
                  <p className="text-lg font-semibold text-rose-600">{summary.unanswered}</p>
                  <p className="text-xs text-slate-500">Pending</p>
                </div>
                <div>
                  <p className="text-lg font-semibold text-violet-600">{summary.marked}</p>
                  <p className="text-xs text-slate-500">Marked</p>
                </div>
              </div>

              {hasSaveError && (
                <div className="space-y-2 rounded-lg bg-rose-50 p-3">
                  <p className="text-xs text-rose-700">
                    {pendingCount} answer{pendingCount === 1 ? '' : 's'} waiting to be saved.
                  </p>
                  <Button size="sm" className="w-full" onClick={flushQueue}>
                    Retry saving
                  </Button>
                </div>
              )}

              <p className="text-xs text-slate-500">
                {summary.answered} of {summary.total} questions answered.
              </p>
            </CardBody>
          </Card>
        </aside>
      </div>

      {/* ---------------- Confirmation ---------------- */}
      <Modal
        open={submitOpen}
        onClose={closeSubmit}
        title="Submit examination?"
        subtitle={exam.title}
        footer={
          <>
            <Button variant="secondary" onClick={closeSubmit} disabled={submitting}>
              Keep working
            </Button>
            <Button
              variant="danger"
              loading={submitting}
              disabled={check.state === 'checking'}
              onClick={() => finalise('modal')}
            >
              {check.state === 'incomplete' ? 'Submit anyway' : 'Submit examination'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <dl className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-lg bg-emerald-50 p-3">
              <dt className="text-xs text-emerald-700">Answered</dt>
              <dd className="text-lg font-semibold text-emerald-700">{summary.answered}</dd>
            </div>
            <div className="rounded-lg bg-rose-50 p-3">
              <dt className="text-xs text-rose-700">Not answered</dt>
              <dd className="text-lg font-semibold text-rose-700">{summary.unanswered}</dd>
            </div>
            <div className="rounded-lg bg-violet-50 p-3">
              <dt className="text-xs text-violet-700">Marked</dt>
              <dd className="text-lg font-semibold text-violet-700">{summary.marked}</dd>
            </div>
          </dl>

          <p className="text-sm text-slate-600">
            Once submitted you cannot change your answers. Your examination will be evaluated
            automatically.
          </p>

          {check.state === 'checking' && (
            <p className="text-sm text-slate-500" role="status">
              Saving your pending answers…
            </p>
          )}

          {check.state === 'incomplete' && (
            <div className="space-y-2 rounded-lg bg-amber-50 p-3">
              <p className="text-sm text-amber-800">
                {check.remaining} answer{check.remaining === 1 ? '' : 's'} could not be saved.
                Submitting now would lose {check.remaining === 1 ? 'it' : 'them'}.
              </p>
              <Button size="sm" variant="secondary" onClick={recheck}>
                Try saving again
              </Button>
            </div>
          )}

          {submitError && (
            <p role="alert" className="text-sm text-rose-600">
              {submitError}
            </p>
          )}
        </div>
      </Modal>

      {/* ---------------- Proctoring warning ---------------- */}
      <Modal
        open={leaveOpen}
        onClose={() => setLeaveOpen(false)}
        title="You left the examination window"
        subtitle={exam.title}
        footer={<Button onClick={() => setLeaveOpen(false)}>Back to the paper</Button>}
      >
        <div className="space-y-3">
          <p className="text-sm text-slate-600">
            Switching tabs or windows while writing is recorded for the invigilator.
            This is warning <strong>{switches}</strong> of {MAX_TAB_SWITCHES}.
          </p>
          <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
            On warning {MAX_TAB_SWITCHES} your paper will be submitted automatically, so stay on
            this window.
          </p>
        </div>
      </Modal>

      {/* ---------------- Blocked-action notice ---------------- */}
      {blockNotice && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-0 bottom-5 z-30 mx-auto w-fit max-w-[90vw] rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white shadow-lg"
        >
          {blockNotice}
        </div>
      )}
    </div>
  )
}

export default ExamAttemptPage
