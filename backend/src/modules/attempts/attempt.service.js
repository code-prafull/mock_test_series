import { ApiError } from '../../utils/ApiError.js'
import { Exam, EXAM_STATUS } from '../exams/exam.model.js'
import { ExamQuestion } from '../exams/examPaper.model.js'
import { User } from '../users/user.model.js'
import { recordAudit, SYSTEM_ACTOR } from '../audit/audit.service.js'
import { OPTION_IDS } from '../questions/question.model.js'
import { Attempt, ATTEMPT_STATUS, MAX_VIOLATIONS } from './attempt.model.js'
import { StudentAnswer } from './studentAnswer.model.js'
import { evaluateAfterFinalisation } from '../results/result.service.js'
import { emitToExam } from '../../realtime/io.js'

/**
 * Examination engine (PRD 8.10) — the highest-priority module.
 *
 * Everything time-related is decided here from the server clock. The browser
 * only renders a countdown; changing the device clock cannot buy a single
 * extra second because every write re-validates `expiresAt`.
 */

const MS_PER_MINUTE = 60_000

/* ------------------------------------------------------------------ views */

/** Attempt shape sent to the student. */
export function toAttemptView(attempt) {
  if (!attempt) return null
  return {
    id: attempt._id.toString(),
    examId: attempt.examId.toString(),
    studentId: attempt.studentId.toString(),
    startedAt: attempt.startedAt?.toISOString() ?? null,
    expiresAt: attempt.expiresAt?.toISOString() ?? null,
    submittedAt: attempt.submittedAt?.toISOString() ?? null,
    status: attempt.status,
    obtainedMarks: attempt.obtainedMarks,
    submissionReason: attempt.submissionReason ?? null,
    answeredCount: attempt.answeredCount ?? 0,
    lastActivityAt: attempt.lastActivityAt?.toISOString() ?? null,
    /** Proctoring: how often this candidate left the paper (PRD 8.11). */
    tabSwitches: attempt.tabSwitches ?? 0,
  }
}

/**
 * Question delivery (PRD 8.9 / 12).
 *
 * `correctOptionId` and `explanation` are stripped here and nowhere else —
 * the snapshot in Mongo still holds them for evaluation, the student never
 * receives them.
 */
async function deliverQuestions(examId) {
  const rows = await ExamQuestion.find({ examId }).sort({ displayOrder: 1 }).lean()
  return rows.map((row, index) => {
    const snapshot = row.questionSnapshot ?? {}
    return {
      id: row.questionId.toString(),
      number: index + 1,
      text: snapshot.questionText ?? '',
      media: snapshot.questionMedia ?? null,
      options: (snapshot.options ?? []).map((option) => ({
        id: option.id,
        text: option.text ?? '',
        media: option.media ?? null,
      })),
      marks: row.marks,
      negativeMarks: row.negativeMarks ?? 0,
      subject: snapshot.subject ?? '',
      topic: snapshot.topic ?? '',
      difficulty: snapshot.difficulty ?? 'MEDIUM',
      // correctOptionId and explanation intentionally absent.
    }
  })
}

/** Saved answers keyed by question id, for resume/recovery (PRD 8.10). */
async function loadAnswers(attemptId) {
  const docs = await StudentAnswer.find({ attemptId }).lean()
  const byQuestion = {}
  for (const doc of docs) {
    byQuestion[doc.questionId.toString()] = {
      questionId: doc.questionId.toString(),
      selectedOptionId: doc.selectedOptionId ?? null,
      isMarkedForReview: Boolean(doc.isMarkedForReview),
      answeredAt: doc.answeredAt?.toISOString() ?? null,
      version: doc.version ?? 0,
    }
  }
  return byQuestion
}

/**
 * The same rows as a flat list, which is what GET /answers returns —
 * the resume payload above keeps the keyed form for O(1) client lookup.
 */
async function listAnswers(attemptId) {
  const byQuestion = await loadAnswers(attemptId)
  return Object.values(byQuestion).sort((a, b) => a.questionId.localeCompare(b.questionId))
}

/* ------------------------------------------------------------- primitives */

function isExpired(attempt, now = Date.now()) {
  return attempt.expiresAt.getTime() <= now
}

/**
 * The attempt ended because the deadline passed.
 *
 * Evaluation (Phase 7) moves the status from EXPIRED to EVALUATED, so status
 * alone no longer answers this. The reason is what the student must be told:
 * running out of time and choosing to submit are different experiences, and
 * reporting the wrong one sends the UI down the wrong path.
 */
function endedByExpiry(attempt) {
  return attempt.status === ATTEMPT_STATUS.EXPIRED || attempt.submissionReason === 'EXPIRED'
}

/**
 * Lazy finalisation of a past-deadline attempt.
 *
 * PRD 8.10 allows a background worker to help, but requires every request to
 * validate the deadline itself — so this runs on demand and is guarded by the
 * status filter, which makes it safe to call concurrently. The first caller
 * to observe the lapse is the one that records it.
 */
export async function finaliseIfExpired(attempt, context = {}) {
  if (attempt.status !== ATTEMPT_STATUS.IN_PROGRESS || !isExpired(attempt)) return attempt

  const finalised = await Attempt.findOneAndUpdate(
    { _id: attempt._id, status: ATTEMPT_STATUS.IN_PROGRESS },
    {
      $set: {
        status: ATTEMPT_STATUS.EXPIRED,
        // The deadline, not "whenever we noticed" — that is the honest record.
        submittedAt: attempt.expiresAt,
        submissionReason: 'EXPIRED',
      },
    },
    { new: true },
  )
  if (!finalised) return await Attempt.findById(attempt._id)

  if (context.auth) {
    await recordAudit({
      actorId: context.auth.userId,
      actorRole: context.auth.role,
      action: 'ATTEMPT_EXPIRED',
      targetType: 'attempt',
      targetId: attempt._id,
      metadata: { examId: attempt.examId.toString(), reason: 'DEADLINE_PASSED' },
      req: context.req ?? null,
    })
  }

  // PRD 8.11 — a deadline reached with nobody clicking also has to reach the
  // invigilator, otherwise the room waits on a poll that may never come.
  emitToExam(attempt.examId, 'attempt:expired', {
    attemptId: attempt._id.toString(),
    studentId: attempt.studentId.toString(),
    reason: 'DEADLINE_PASSED',
  })

  // PRD 8.12 — an expired paper is still a paper; mark it straight away so
  // the HOD never sees a finished attempt waiting on a manual step.
  return evaluateAfterFinalisation(finalised, context)
}

/**
 * Closes every attempt whose deadline has already passed, whether or not the
 * student ever comes back (PRD 8.10 / 9.5 "background reconciliation").
 *
 * This is an accelerant, never the authority: the request path still validates
 * its own deadline on every read and write, so a sweep that dies changes no
 * outcome — it only delays the moment the lapse is recorded. `finaliseIfExpired`
 * keeps the status guard, so running both at once is safe and the first
 * observer is the one that records it.
 *
 * Returns how many this pass actually closed, which is what the job logs.
 */
export async function finaliseExpiredAttempts({ now = new Date(), limit = 200 } = {}) {
  const stale = await Attempt.find({
    status: ATTEMPT_STATUS.IN_PROGRESS,
    expiresAt: { $lte: now },
  })
    .sort({ expiresAt: 1 })
    .limit(limit)

  let closed = 0
  for (const attempt of stale) {
    const result = await finaliseIfExpired(attempt, { auth: SYSTEM_ACTOR })
    // Anything that is no longer IN_PROGRESS moved during this pass — by us,
    // or by a request racing us. Either way the row is no longer stale.
    if (result?.status !== ATTEMPT_STATUS.IN_PROGRESS) closed += 1
  }

  return { scanned: stale.length, closed }
}

/** Loads an attempt and proves it belongs to the requesting student. */
async function loadOwnAttempt(attemptId, auth) {
  const attempt = await Attempt.findById(attemptId)
  if (!attempt) throw ApiError.notFound('Attempt not found')
  if (attempt.studentId.toString() !== auth.userId) {
    throw ApiError.forbidden('This attempt does not belong to you')
  }
  return attempt
}

/** The full state a student needs to (re)enter an examination. */
async function buildResumePayload(attempt, exam, resumed = false) {
  const [questions, answers] = await Promise.all([
    deliverQuestions(exam._id),
    loadAnswers(attempt._id),
  ])
  return {
    resumed,
    attempt: toAttemptView(attempt),
    exam: {
      id: exam._id.toString(),
      title: exam.title,
      instructions: exam.instructions ?? '',
      duration: exam.duration,
      totalMarks: exam.totalMarks,
      passingMarks: exam.passingMarks,
      negativeMarkingEnabled: exam.negativeMarkingEnabled,
      startTime: exam.startTime.toISOString(),
      endTime: exam.endTime.toISOString(),
      status: exam.status,
    },
    questions,
    answers,
    /** Client clock correction — the browser must not trust its own clock. */
    serverEpoch: Date.now(),
  }
}

/* ------------------------------------------------------------- start flow */

/**
 * Student dashboard (PRD 8.2) — the exams this student may sit, bucketed.
 *
 * `state` is derived, never stored: UPcoming/OPEN/IN_PROGRESS depend on the
 * server clock, so a stale row can never claim an exam is still open.
 */
export async function listMyExams(auth) {
  const student = await User.findById(auth.userId)
  if (!student || student.role !== 'STUDENT') {
    throw ApiError.forbidden('Only students have an examination dashboard')
  }
  if (student.semester == null || !student.section) {
    return { upcoming: [], active: [], completed: [], serverEpoch: Date.now() }
  }

  const now = Date.now()

  const exams = await Exam.find({
    assignedGroups: {
      $elemMatch: { semester: student.semester, section: student.section },
    },
    status: {
      $in: [EXAM_STATUS.SCHEDULED, EXAM_STATUS.LIVE, EXAM_STATUS.PAUSED, EXAM_STATUS.COMPLETED, EXAM_STATUS.RESULTS_PUBLISHED],
    },
  })
    .sort({ startTime: 1 })
    .lean()

  const examIds = exams.map((exam) => exam._id)
  const attempts = examIds.length
    ? await Attempt.find({ examId: { $in: examIds }, studentId: student._id }).lean()
    : []
  const attemptByExam = new Map(attempts.map((attempt) => [attempt.examId.toString(), attempt]))

  const upcoming = []
  const active = []
  const completed = []

  for (const exam of exams) {
    const attempt = attemptByExam.get(exam._id.toString()) ?? null
    const start = exam.startTime.getTime()
    const end = exam.endTime.getTime()
    const withinWindow = now >= start && now <= end
    const examOpen = exam.status === EXAM_STATUS.LIVE && withinWindow

    let state
    if (attempt && attempt.status !== ATTEMPT_STATUS.IN_PROGRESS) {
      state = 'COMPLETED'
    } else if (attempt && attempt.status === ATTEMPT_STATUS.IN_PROGRESS) {
      state = isExpired(attempt, now) ? 'EXPIRED' : 'IN_PROGRESS'
    } else if (now < start) {
      state = 'UPCOMING'
    } else if (examOpen) {
      state = 'OPEN'
    } else {
      state = 'CLOSED'
    }

    const item = {
      id: exam._id.toString(),
      title: exam.title,
      description: exam.description ?? '',
      duration: exam.duration,
      totalMarks: exam.totalMarks,
      passingMarks: exam.passingMarks,
      startTime: exam.startTime.toISOString(),
      endTime: exam.endTime.toISOString(),
      status: exam.status,
      resultVisibility: exam.resultVisibility,
      state,
      attempt: toAttemptView(attempt),
      canStart: state === 'IN_PROGRESS' || state === 'OPEN',
    }

    if (state === 'UPCOMING') upcoming.push(item)
    else if (state === 'IN_PROGRESS' || state === 'OPEN') active.push(item)
    else completed.push(item)
  }

  return { upcoming, active, completed, serverEpoch: Date.now() }
}

/**
 * PRD 8.10 examination start flow:
 * validate assignment → check availability → find or create the attempt →
 * calculate expiry → deliver the permitted paper.
 */
export async function startAttempt(auth, examId, req) {
  const student = await User.findById(auth.userId)
  if (!student || !student.isActive) throw ApiError.forbidden('Your account is not active')
  if (student.role !== 'STUDENT') throw ApiError.forbidden('Only students can sit examinations')
  if (student.semester == null || !student.section) {
    throw ApiError.forbidden('Your profile has no semester or section, so you cannot be assigned')
  }

  const exam = await Exam.findById(examId)
  if (!exam) throw ApiError.notFound('Examination not found')

  const now = Date.now()

  // 4 — availability. DRAFT/SCHEDULED/PAUSED/COMPLETED are all unavailable.
  if (exam.status !== EXAM_STATUS.LIVE) {
    throw ApiError.conflict('This examination is not open right now', 'EXAM_NOT_AVAILABLE')
  }
  if (now < exam.startTime.getTime()) {
    throw ApiError.conflict('This examination has not started yet', 'EXAM_NOT_AVAILABLE')
  }
  if (now > exam.endTime.getTime()) {
    throw ApiError.conflict('The window for this examination has closed', 'EXAM_NOT_AVAILABLE')
  }

  // 3 — assignment by semester + section (confirmed decision).
  const isAssigned = exam.assignedGroups.some(
    (group) => group.semester === student.semester && group.section === student.section,
  )
  if (!isAssigned) throw ApiError.forbidden('You are not assigned to this examination')

  // The paper must exist, or there is nothing to sit.
  const paperSize = await ExamQuestion.countDocuments({ examId: exam._id })
  if (paperSize === 0) {
    throw ApiError.conflict('This examination has no questions on its paper', 'EXAM_HAS_NO_QUESTIONS')
  }

  // 5 — an existing attempt wins over creating a new one.
  const existing = await Attempt.findOne({ examId: exam._id, studentId: student._id })
  if (existing) {
    if (existing.status === ATTEMPT_STATUS.IN_PROGRESS) {
      if (isExpired(existing)) {
        await finaliseIfExpired(existing, { auth, req })
        throw ApiError.conflict('The time for this examination has ended', 'ATTEMPT_EXPIRED')
      }
      return buildResumePayload(existing, exam, true)
    }
    // The attempt is finished: say WHY it finished, so the student is not
    // told they "already completed" an examination they never finished.
    if (endedByExpiry(existing)) {
      throw ApiError.conflict('The time for this examination has ended', 'ATTEMPT_EXPIRED')
    }
    throw ApiError.conflict('You have already completed this examination', 'ATTEMPT_ALREADY_COMPLETED')
  }

  // 7 — expiry = now + duration, clamped so it can never outlive the exam window.
  const startedAt = new Date(now)
  const expiresAt = new Date(Math.min(now + exam.duration * MS_PER_MINUTE, exam.endTime.getTime()))
  if (expiresAt.getTime() <= now) {
    throw ApiError.conflict('There is no time left in this examination window', 'EXAM_NOT_AVAILABLE')
  }

  let attempt
  try {
    attempt = await Attempt.create({
      examId: exam._id,
      studentId: student._id,
      startedAt,
      expiresAt,
      status: ATTEMPT_STATUS.IN_PROGRESS,
      lastActivityAt: startedAt,
      answeredCount: 0,
    })
  } catch (error) {
    // Two parallel "start" clicks: the unique index lets exactly one win, and
    // the loser resumes the winner's attempt instead of failing.
    if (error?.code === 11000) {
      const raced = await Attempt.findOne({ examId: exam._id, studentId: student._id })
      if (raced) return buildResumePayload(raced, exam, true)
    }
    throw error
  }

  await recordAudit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'ATTEMPT_STARTED',
    targetType: 'attempt',
    targetId: attempt._id,
    metadata: { examId: exam._id.toString(), title: exam.title, expiresAt: expiresAt.toISOString() },
    req,
  })

  // PRD 8.11 — the invigilator's room learns a candidate has joined.
  emitToExam(exam._id, 'attempt:started', {
    attemptId: attempt._id.toString(),
    studentId: auth.userId,
    expiresAt: expiresAt.toISOString(),
  })

  // 8 — permitted question paper (answer key withheld).
  return buildResumePayload(attempt, exam)
}

/* --------------------------------------------------------------- reads */

export async function getAttempt(auth, attemptId, req) {
  const attempt = await loadOwnAttempt(attemptId, auth)
  // A reload after the deadline must show EXPIRED, not a dead IN_PROGRESS.
  const current = await finaliseIfExpired(attempt, { auth, req })
  const exam = await Exam.findById(current.examId)
  if (!exam) throw ApiError.notFound('Examination not found')
  return buildResumePayload(current, exam)
}

export async function getQuestions(auth, attemptId) {
  const attempt = await loadOwnAttempt(attemptId, auth)
  return deliverQuestions(attempt.examId)
}

export async function getAnswers(auth, attemptId) {
  const attempt = await loadOwnAttempt(attemptId, auth)
  return listAnswers(attempt._id)
}

/* ------------------------------------------------------- answer saving */

/**
 * PRD 8.10 answer saving — validates access, status, deadline, question
 * membership and option membership, then persists idempotently.
 *
 * Returns an acknowledgment only after the write is durable (PRD 8.10).
 */
export async function saveAnswer(auth, attemptId, questionId, patch, req) {
  const attempt = await loadOwnAttempt(attemptId, auth)

  // Order matters: an attempt whose deadline passed must say "time is over",
  // while one the student submitted early must say "already submitted".
  if (attempt.status !== ATTEMPT_STATUS.IN_PROGRESS) {
    if (endedByExpiry(attempt)) {
      throw ApiError.conflict('The time for this examination has ended', 'ATTEMPT_EXPIRED')
    }
    throw ApiError.conflict('This examination has already been submitted', 'ATTEMPT_CLOSED')
  }
  if (isExpired(attempt)) {
    await finaliseIfExpired(attempt, { auth, req })
    throw ApiError.conflict('The time for this examination has ended', 'ATTEMPT_EXPIRED')
  }

  // 4 — question membership: it must be on this attempt's paper.
  const row = await ExamQuestion.findOne({ examId: attempt.examId, questionId })
  if (!row) {
    throw ApiError.badRequest('That question is not on this examination paper', 'QUESTION_NOT_ON_PAPER')
  }

  const { selectedOptionId, isMarkedForReview } = patch
  if (selectedOptionId !== undefined && selectedOptionId !== null) {
    const known = (row.questionSnapshot?.options ?? []).some((option) => option.id === selectedOptionId)
    if (!known || !OPTION_IDS.includes(selectedOptionId)) {
      throw ApiError.badRequest('That option does not exist on this question', 'INVALID_OPTION')
    }
  }

  const now = new Date()
  const existing = await StudentAnswer.findOne({ attemptId: attempt._id, questionId })

  const nextSelected = selectedOptionId !== undefined ? selectedOptionId : (existing?.selectedOptionId ?? null)
  const nextMarked =
    isMarkedForReview !== undefined ? Boolean(isMarkedForReview) : Boolean(existing?.isMarkedForReview)

  // A retry of an identical payload is a true no-op, so the version the client
  // already holds stays valid.
  if (existing && existing.selectedOptionId === nextSelected && existing.isMarkedForReview === nextMarked) {
    return {
      saved: true,
      questionId: questionId.toString(),
      selectedOptionId: existing.selectedOptionId ?? null,
      isMarkedForReview: Boolean(existing.isMarkedForReview),
      version: existing.version ?? 0,
      savedAt: (existing.updatedAt ?? existing.createdAt)?.toISOString() ?? now.toISOString(),
      answeredCount: attempt.answeredCount ?? 0,
      unchanged: true,
    }
  }

  // `answeredAt` records when the current selection was made: it moves only
  // when the selection itself changes, so a mark-for-review toggle or an
  // idempotent retry leaves it alone. Clearing the selection nulls it.
  const selectionChanged = !existing || existing.selectedOptionId !== nextSelected
  const nextAnsweredAt = nextSelected
    ? selectionChanged
      ? now
      : (existing.answeredAt ?? now)
    : null

  const saved = await StudentAnswer.findOneAndUpdate(
    { attemptId: attempt._id, questionId },
    {
      $set: {
        selectedOptionId: nextSelected,
        isMarkedForReview: nextMarked,
        answeredAt: nextAnsweredAt,
      },
      $inc: { version: 1 },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true, timestamps: true },
  )

  const answeredCount = await StudentAnswer.countDocuments({
    attemptId: attempt._id,
    selectedOptionId: { $ne: null },
  })

  await Attempt.updateOne(
    { _id: attempt._id },
    { $set: { lastActivityAt: now, answeredCount } },
  )

  // Only real selection changes are pushed: an idempotent retry or a
  // mark-for-review toggle does not move the room's numbers.
  if (selectionChanged) {
    emitToExam(attempt.examId, 'answer:saved', {
      attemptId: attempt._id.toString(),
      studentId: auth.userId,
      answeredCount,
      lastActivityAt: now.toISOString(),
    })
  }

  return {
    saved: true,
    questionId: questionId.toString(),
    selectedOptionId: saved.selectedOptionId ?? null,
    isMarkedForReview: Boolean(saved.isMarkedForReview),
    version: saved.version ?? 0,
    savedAt: (saved.updatedAt ?? now).toISOString(),
    answeredCount,
    unchanged: false,
  }
}

/* -------------------------------------------------------- submission */

/* ---------------------------------------------------------- proctoring */

/**
 * PRD 8.11 — the student's browser reports that it left the paper.
 *
 * The payload carries only *what* happened; the count is owned here, so a
 * client cannot reset, under-report or replay an old value. Only an open
 * attempt can accrue violations, and a late beacon after submission answers
 * exactly like `saveAnswer` does — it cannot rewrite a finished record.
 */
export async function reportViolation(auth, attemptId, type, req) {
  const attempt = await loadOwnAttempt(attemptId, auth)

  if (attempt.status !== ATTEMPT_STATUS.IN_PROGRESS) {
    throw ApiError.conflict('This examination has already been submitted', 'ATTEMPT_CLOSED')
  }
  if (isExpired(attempt)) {
    await finaliseIfExpired(attempt, { auth, req })
    throw ApiError.conflict('The time for this examination has ended', 'ATTEMPT_EXPIRED')
  }

  const now = new Date()
  // Leaving the paper is what the invigilator counts; a blocked copy or
  // shortcut is recorded but does not consume the student's warnings.
  const countsAsSwitch = type === 'TAB_SWITCH' || type === 'WINDOW_BLUR'

  const update = {
    $push: {
      violations: { $each: [{ type, at: now }], $slice: -MAX_VIOLATIONS },
    },
  }
  if (countsAsSwitch) update.$inc = { tabSwitches: 1 }

  const updated = await Attempt.findOneAndUpdate(
    { _id: attempt._id, status: ATTEMPT_STATUS.IN_PROGRESS },
    update,
    { new: true },
  )

  // PRD 8.11 — the room learns at once rather than on its next poll.
  emitToExam(attempt.examId, 'attempt:violation', {
    attemptId: attempt._id.toString(),
    studentId: auth.userId,
    type,
    tabSwitches: updated?.tabSwitches ?? 0,
    at: now.toISOString(),
  })

  return {
    recorded: true,
    type,
    tabSwitches: updated?.tabSwitches ?? 0,
    at: now.toISOString(),
  }
}

/**
 * PRD 8.10 manual submission.
 *
 * The status filter makes finalisation atomic and idempotent: a retry, or a
 * request racing the expiry sweep, finds no IN_PROGRESS row and is answered
 * with the already-final state instead of double-finalising.
 */
export async function submitAttempt(auth, attemptId, req) {
  const attempt = await loadOwnAttempt(attemptId, auth)

  if (attempt.status !== ATTEMPT_STATUS.IN_PROGRESS) {
    return {
      finalised: false,
      alreadyFinalised: true,
      attempt: toAttemptView(attempt),
      answeredCount: attempt.answeredCount ?? 0,
      totalQuestions: await ExamQuestion.countDocuments({ examId: attempt.examId }),
    }
  }

  const expired = isExpired(attempt)
  const now = new Date()

  const finalised = await Attempt.findOneAndUpdate(
    { _id: attempt._id, status: ATTEMPT_STATUS.IN_PROGRESS },
    {
      $set: {
        status: expired ? ATTEMPT_STATUS.EXPIRED : ATTEMPT_STATUS.SUBMITTED,
        submittedAt: expired ? attempt.expiresAt : now,
        submissionReason: expired ? 'EXPIRED' : 'MANUAL',
        lastActivityAt: now,
      },
    },
    { new: true },
  )

  if (!finalised) {
    const current = await Attempt.findById(attempt._id)
    return {
      finalised: false,
      alreadyFinalised: true,
      attempt: toAttemptView(current),
      answeredCount: current?.answeredCount ?? 0,
      totalQuestions: await ExamQuestion.countDocuments({ examId: attempt.examId }),
    }
  }

  const [answeredCount, totalQuestions] = await Promise.all([
    StudentAnswer.countDocuments({ attemptId: attempt._id, selectedOptionId: { $ne: null } }),
    ExamQuestion.countDocuments({ examId: attempt.examId }),
  ])
  await Attempt.updateOne({ _id: attempt._id }, { $set: { answeredCount } })

  await recordAudit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: expired ? 'ATTEMPT_EXPIRED' : 'ATTEMPT_SUBMITTED',
    targetType: 'attempt',
    targetId: attempt._id,
    metadata: {
      examId: attempt.examId.toString(),
      answeredCount,
      totalQuestions,
      submissionReason: expired ? 'EXPIRED' : 'MANUAL',
    },
    req,
  })

  // PRD 8.10 step 7 — evaluation marks the paper here (PRD 8.12). A marking
  // failure never fails the submission: the attempt is already durable and is
  // parked in EVALUATION_PENDING for the results sweep to pick up.
  const evaluated = await evaluateAfterFinalisation(finalised, { auth, req })

  // PRD 8.11 — one submission changes the room's counts, so push it rather
  // than waiting for the dashboard's next poll.
  emitToExam(attempt.examId, expired ? 'attempt:expired' : 'attempt:submitted', {
    attemptId: attempt._id.toString(),
    studentId: auth.userId,
    answeredCount,
    totalQuestions,
    obtainedMarks: evaluated?.obtainedMarks ?? null,
  })

  return {
    finalised: true,
    alreadyFinalised: false,
    attempt: toAttemptView(evaluated),
    answeredCount,
    totalQuestions,
  }
}

export default {
  listMyExams,
  startAttempt,
  getAttempt,
  getQuestions,
  getAnswers,
  saveAnswer,
  reportViolation,
  submitAttempt,
}
