/**
 * Phase 8 sweep tests — scheduled reconciliation (PRD 9.5).
 *
 * Run with:  npm run test:phase8
 *
 * The sweeps are background jobs: there is no HTTP surface to poke, so they
 * are driven directly against the database. That also keeps the suite fast
 * and independent of whether the API happens to be running. Everything this
 * creates is removed again, so the run is repeatable against the shared dev
 * database.
 */

import mongoose from 'mongoose'

// Loads and validates backend/.env, same as the server does.
import '../src/config/env.js'

import { User } from '../src/modules/users/user.model.js'
import { ROLES } from '../src/modules/users/roles.js'
import { Exam, EXAM_STATUS } from '../src/modules/exams/exam.model.js'
import { ExamQuestion } from '../src/modules/exams/examPaper.model.js'
import { Question } from '../src/modules/questions/question.model.js'
import { Attempt, ATTEMPT_STATUS } from '../src/modules/attempts/attempt.model.js'
import { StudentAnswer } from '../src/modules/attempts/studentAnswer.model.js'
import { Result } from '../src/modules/results/result.model.js'
import { AuditLog } from '../src/modules/audit/audit.model.js'

import { completeExpiredExams } from '../src/modules/exams/exam.service.js'
import { finaliseExpiredAttempts } from '../src/modules/attempts/attempt.service.js'

const MINUTE = 60_000

let failures = 0
let passes = 0

function check(label, condition, detail = '') {
  if (condition) {
    passes += 1
    console.log(`  ok   ${label}`)
  } else {
    failures += 1
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`)
  }
}

const past = (minutesAgo) => new Date(Date.now() - minutesAgo * MINUTE)
const future = (minutesAhead) => new Date(Date.now() + minutesAhead * MINUTE)

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

const created = {
  exams: [],
  questions: [],
  examQuestions: [],
  attempts: [],
  answers: [],
  results: [],
  users: [],
}

/**
 * One student per attempt. The model enforces "one student sits a given
 * examination exactly once" with a unique index, so the three states this
 * suite compares need three different people.
 */
async function makeStudent(label) {
  const stamp = `${Date.now()}-${created.users.length}`
  const student = await User.create({
    name: `Sweep Fixture ${label}`,
    email: `sweep-${label}-${stamp}@cse.edu`,
    passwordHash: 'x',
    role: ROLES.STUDENT,
    rollNumber: `SWP${stamp}`,
    semester: 5,
    section: 'A',
  })
  created.users.push(student._id)
  return student
}

async function makeExam(overrides = {}) {
  const exam = await Exam.create({
    title: 'Sweep fixture',
    duration: 30,
    startTime: past(60),
    endTime: future(60),
    totalMarks: 4,
    passingMarks: 2,
    status: EXAM_STATUS.LIVE,
    createdBy: created.hod._id,
    ...overrides,
  })
  created.exams.push(exam._id)
  return exam
}

async function cleanup() {
  if (created.results.length) await Result.deleteMany({ _id: { $in: created.results } })
  if (created.answers.length) await StudentAnswer.deleteMany({ _id: { $in: created.answers } })
  if (created.attempts.length) await Attempt.deleteMany({ _id: { $in: created.attempts } })
  if (created.examQuestions.length) await ExamQuestion.deleteMany({ _id: { $in: created.examQuestions } })
  if (created.questions.length) await Question.deleteMany({ _id: { $in: created.questions } })
  if (created.exams.length) await Exam.deleteMany({ _id: { $in: created.exams } })
  if (created.users.length) await User.deleteMany({ _id: { $in: created.users } })
}

/* ------------------------------------------------------------------ */
/* Examination sweep                                                   */
/* ------------------------------------------------------------------ */

async function testExamSweep() {
  console.log('\n[exam lifecycle sweep]')

  const liveExpired = await makeExam({ title: 'LIVE past end', status: EXAM_STATUS.LIVE, endTime: past(5) })
  const pausedExpired = await makeExam({ title: 'PAUSED past end', status: EXAM_STATUS.PAUSED, endTime: past(10) })
  const scheduledExpired = await makeExam({ title: 'SCHEDULED past end', status: EXAM_STATUS.SCHEDULED, endTime: past(1) })

  // Must be left alone.
  const liveRunning = await makeExam({ title: 'LIVE still running', status: EXAM_STATUS.LIVE, endTime: future(30) })
  const draftExpired = await makeExam({ title: 'DRAFT past end', status: EXAM_STATUS.DRAFT, endTime: past(60) })
  const cancelledExpired = await makeExam({ title: 'CANCELLED past end', status: EXAM_STATUS.CANCELLED, endTime: past(60) })
  const publishedExpired = await makeExam({ title: 'PUBLISHED past end', status: EXAM_STATUS.RESULTS_PUBLISHED, endTime: past(60) })

  const completed = await completeExpiredExams()
  const completedIds = completed.map((e) => String(e._id))

  check('a LIVE examination past its end time is completed',
    completedIds.includes(String(liveExpired._id)), completedIds.join(','))
  check('a PAUSED examination past its end time is completed',
    completedIds.includes(String(pausedExpired._id)))
  check('a SCHEDULED examination whose window closed is completed',
    completedIds.includes(String(scheduledExpired._id)))

  check('a LIVE examination still inside its window is untouched',
    completedIds.includes(String(liveRunning._id)) === false)
  check('a DRAFT is never auto-completed',
    completedIds.includes(String(draftExpired._id)) === false)
  check('a CANCELLED examination is never auto-completed',
    completedIds.includes(String(cancelledExpired._id)) === false)
  check('published results are never auto-completed',
    completedIds.includes(String(publishedExpired._id)) === false)

  const reloaded = async (exam) => Exam.findById(exam._id)
  check('the completed examination really moved to COMPLETED',
    (await reloaded(liveExpired)).status === EXAM_STATUS.COMPLETED)
  check('the running examination is still LIVE',
    (await reloaded(liveRunning)).status === EXAM_STATUS.LIVE)
  check('the draft is still DRAFT',
    (await reloaded(draftExpired)).status === EXAM_STATUS.DRAFT)

  check('the status change bumps the optimistic revision',
    (await reloaded(liveExpired)).revision >= 1,
    `revision=${(await reloaded(liveExpired)).revision}`)

  // PRD 8.16 — an automatic completion still has to be attributable.
  const audit = await AuditLog.findOne({
    action: 'EXAM_COMPLETED',
    targetType: 'exam',
    targetId: String(liveExpired._id),
  }).sort({ createdAt: -1 })

  check('the automatic completion is audited', Boolean(audit))
  check('the audit names SYSTEM as the actor, not a person',
    audit?.actorRole === 'SYSTEM' && audit?.actorId == null,
    `role=${audit?.actorRole} actor=${audit?.actorId}`)
  check('the audit records why the clock acted',
    audit?.metadata?.reason === 'END_TIME_PASSED',
    JSON.stringify(audit?.metadata))
  check('the audit records the status it came from',
    audit?.metadata?.from === EXAM_STATUS.LIVE, `from=${audit?.metadata?.from}`)

  // PRD 9.5 — idempotent: a second pass has nothing left to do.
  const second = await completeExpiredExams()
  check('a second pass finds nothing left to complete', second.length === 0,
    JSON.stringify(second.map((e) => e.title)))
}

/* ------------------------------------------------------------------ */
/* Attempt sweep                                                       */
/* ------------------------------------------------------------------ */

async function testAttemptSweep() {
  console.log('\n[attempt expiry sweep]')

  // A finished paper with one question, so finalisation can grade it.
  const exam = await makeExam({ title: 'Attempt sweep paper', status: EXAM_STATUS.COMPLETED, endTime: past(30) })

  const question = await Question.create({
    questionText: 'What is 2 + 2?',
    options: [
      { id: 'A', text: '3' },
      { id: 'B', text: '4' },
      { id: 'C', text: '5' },
      { id: 'D', text: '6' },
    ],
    correctOptionId: 'B',
    marks: 4,
    subject: 'Sweep fixture',
    topic: 'sweep',
    createdBy: created.hod._id,
  })
  created.questions.push(question._id)

  const examQuestion = await ExamQuestion.create({
    examId: exam._id,
    questionId: question._id,
    displayOrder: 1,
    marks: 4,
    questionSnapshot: {
      questionText: question.questionText,
      options: question.options,
      correctOptionId: 'B',
      subject: 'Sweep fixture',
      topic: 'sweep',
      difficulty: 'MEDIUM',
      explanation: '',
    },
    addedBy: created.hod._id,
  })
  created.examQuestions.push(examQuestion._id)

  const deadline = past(3)
  const stale = await Attempt.create({
    examId: exam._id,
    studentId: (await makeStudent('stale'))._id,
    startedAt: past(33),
    expiresAt: deadline,
    status: ATTEMPT_STATUS.IN_PROGRESS,
    answeredCount: 1,
    totalQuestions: 1,
  })
  created.attempts.push(stale._id)

  // The student answered correctly, so grading has real data to work with.
  const answer = await StudentAnswer.create({
    attemptId: stale._id,
    questionId: question._id,
    selectedOptionId: 'B',
    answeredAt: past(32),
    version: 1,
  })
  created.answers.push(answer._id)

  // Must be left alone.
  const fresh = await Attempt.create({
    examId: exam._id,
    studentId: (await makeStudent('fresh'))._id,
    startedAt: past(2),
    expiresAt: future(28),
    status: ATTEMPT_STATUS.IN_PROGRESS,
  })
  created.attempts.push(fresh._id)

  const alreadySubmitted = await Attempt.create({
    examId: exam._id,
    studentId: (await makeStudent('submitted'))._id,
    startedAt: past(40),
    expiresAt: past(10),
    status: ATTEMPT_STATUS.SUBMITTED,
    submittedAt: past(12),
    submissionReason: 'MANUAL',
  })
  created.attempts.push(alreadySubmitted._id)

  const first = await finaliseExpiredAttempts()
  check('the sweep reports the stale row it found', first.scanned >= 1,
    JSON.stringify(first))
  check('the sweep closed at least one attempt', first.closed >= 1, JSON.stringify(first))

  const reloaded = async (attempt) => Attempt.findById(attempt._id)

  const staleAfter = await reloaded(stale)
  check('the past-deadline attempt is no longer IN_PROGRESS',
    staleAfter.status !== ATTEMPT_STATUS.IN_PROGRESS, staleAfter.status)
  check('it records EXPIRED as the reason it ended',
    staleAfter.submissionReason === 'EXPIRED', String(staleAfter.submissionReason))
  check('submittedAt is the deadline, not the moment we noticed',
    staleAfter.submittedAt?.toISOString() === deadline.toISOString(),
    `${staleAfter.submittedAt} vs ${deadline}`)
  check('it was graded automatically (PRD 8.12)',
    staleAfter.status === ATTEMPT_STATUS.EVALUATED, staleAfter.status)
  check('the marks from grading are on the attempt',
    typeof staleAfter.obtainedMarks === 'number', String(staleAfter.obtainedMarks))

  const result = await Result.findOne({ attemptId: stale._id })
  check('a result document was written', Boolean(result))
  check('the correct answer was marked right', result?.correctAnswers === 1,
    JSON.stringify(result && { correct: result.correctAnswers, obtained: result.obtainedMarks }))

  check('an attempt still inside its window is untouched',
    (await reloaded(fresh)).status === ATTEMPT_STATUS.IN_PROGRESS)
  check('an already-submitted attempt is not re-finalised',
    (await reloaded(alreadySubmitted)).status === ATTEMPT_STATUS.SUBMITTED)

  const audit = await AuditLog.findOne({
    action: 'ATTEMPT_EXPIRED',
    targetType: 'attempt',
    targetId: String(stale._id),
  }).sort({ createdAt: -1 })

  check('the automatic submission is audited', Boolean(audit))
  check('the audit names SYSTEM as the actor',
    audit?.actorRole === 'SYSTEM' && audit?.actorId == null,
    `role=${audit?.actorRole} actor=${audit?.actorId}`)

  const second = await finaliseExpiredAttempts()
  check('a second pass finds nothing left to close', second.closed === 0,
    JSON.stringify(second))
}

/* ------------------------------------------------------------------ */

async function main() {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15_000 })

  created.hod = await User.create({
    name: 'Sweep Fixture HOD',
    email: `sweep-hod-${Date.now()}@cse.edu`,
    passwordHash: 'x',
    role: ROLES.HOD,
  })
  created.users.push(created.hod._id)

  try {
    await testExamSweep()
    await testAttemptSweep()
  } finally {
    await cleanup().catch((error) => console.error('cleanup failed:', error.message))
    await mongoose.disconnect().catch(() => {})
  }

  console.log(`\n${passes} passed, ${failures} failed`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
