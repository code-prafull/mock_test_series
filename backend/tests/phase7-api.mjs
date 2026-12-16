/**
 * Phase 7 API regression — evaluation and results (PRD 8.12 / 8.13 / 8.14).
 *
 * Run with:  npm run test:phase7   (backend must be running on :5000)
 *
 * Pure Node (fetch), no test framework. Exits non-zero on any failure so it
 * is usable from CI later. Fixtures are cancelled again at the end, so the
 * run is repeatable.
 */

import mongoose from 'mongoose'

// Loads and validates backend/.env, same as the server does.
import '../src/config/env.js'
import { ExamQuestion } from '../src/modules/exams/examPaper.model.js'

const BASE = process.env.API_BASE ?? 'http://localhost:5000/api/v1'

/** Captured before the first request so audit assertions ignore stale rows. */
const runStartedAt = new Date()

let failures = 0
let passes = 0

const createdExamIds = []
const createdQuestionIds = []

function check(label, condition, detail = '') {
  if (condition) {
    passes += 1
    console.log(`  ok   ${label}`)
  } else {
    failures += 1
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`)
  }
}

async function call(method, path, { token, body } = {}) {
  const headers = {}
  if (token) headers.Authorization = `Bearer ${token}`

  let payload
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }

  const res = await fetch(BASE + path, { method, headers, body: payload })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    /* non-JSON response (CSV export) */
  }
  return { status: res.status, body: json, text, headers: Object.fromEntries(res.headers) }
}

async function login(email, password) {
  const { status, body } = await call('POST', '/auth/login', { body: { email, password } })
  if (status !== 200) throw new Error(`login failed for ${email}: ${status}`)
  return { token: body.data.accessToken, user: body.data.user }
}

const idOf = (record) => record?.id ?? record?._id ?? null

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

async function createQuestion(token, overrides = {}) {
  const res = await call('POST', '/questions', {
    token,
    body: {
      questionText: 'What is the time complexity of binary search?',
      options: [
        { id: 'A', text: 'O(n)' },
        { id: 'B', text: 'O(log n)' },
        { id: 'C', text: 'O(n log n)' },
        { id: 'D', text: 'O(1)' },
      ],
      correctOptionId: 'B',
      marks: 4,
      difficulty: 'MEDIUM',
      subject: 'Algorithms',
      topic: 'Evaluation fixture',
      ...overrides,
    },
  })
  const id = idOf(res.body?.data)
  if (id) createdQuestionIds.push(id)
  return { res, id }
}

/**
 * Builds a paper of the given marks, publishes it and (optionally) goes LIVE.
 * `marks` also fixes the pass mark so the expected PASS/FAIL is deterministic.
 */
async function buildExam(
  hodToken,
  { title, assignedGroups, marks, facultyIds = [], passingMarks = 6, negative = false, live = true },
) {
  const start = new Date(Date.now() - 15 * 60_000)
  const end = new Date(Date.now() + 180 * 60_000)

  const totalMarks = marks.reduce((sum, value) => sum + value, 0)
  // The publish guard refuses a pass mark above the paper total, so clamp the
  // requested value instead of letting a small fixture fail to publish.
  const passMark = Math.min(passingMarks, totalMarks)

  const examRes = await call('POST', '/exams', {
    token: hodToken,
    body: {
      title,
      duration: 30,
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      totalMarks,
      passingMarks: passMark,
      assignedGroups,
      facultyIds,
      ...(negative ? { negativeMarkingEnabled: true, negativeMarks: 2 } : {}),
    },
  })
  const examId = idOf(examRes.body?.data)
  if (examId) createdExamIds.push(examId)

  const questionIds = []
  for (const value of marks) {
    const { id } = await createQuestion(hodToken, { marks: value, negativeMarks: negative ? 2 : 0, topic: title })
    questionIds.push(id)
  }

  const attach = await call('POST', `/exams/${examId}/questions`, {
    token: hodToken,
    body: { questionIds },
  })

  const published = await call('POST', `/exams/${examId}/publish`, { token: hodToken })
  if (live) await call('POST', `/exams/${examId}/start`, { token: hodToken })

  return { examId, questionIds, attach, published }
}

/** Sits an attempt: `answers` maps question index -> option id (null = skip). */
async function sitExam(studentToken, examId, questionIds, answers) {
  const started = await call('POST', `/exams/${examId}/attempts`, { token: studentToken })
  const attemptId = idOf(started.body?.data?.attempt)
  if (!attemptId) return { started, attemptId: null }

  for (const [index, optionId] of Object.entries(answers)) {
    if (optionId == null) continue
    await call('PUT', `/attempts/${attemptId}/answers/${questionIds[Number(index)]}`, {
      token: studentToken,
      body: { selectedOptionId: optionId },
    })
  }

  const submitted = await call('POST', `/attempts/${attemptId}/submit`, { token: studentToken })
  return { started, attemptId, submitted }
}

/* ------------------------------------------------------------------ */
/* Evaluation (PRD 8.12)                                               */
/* ------------------------------------------------------------------ */

async function testEvaluation(tokens, fixture) {
  console.log('\n[evaluation]')

  const { examId, questionIds } = fixture

  // Rahul: one right (4), one wrong (6), one skipped (2) — pass mark is 6,
  // so 4 marks is a FAIL by construction.
  const rahul = await sitExam(tokens.student, examId, questionIds, { 0: 'B', 1: 'A', 2: null })
  check('first student submitted', rahul.submitted?.status === 200, `${rahul.submitted?.status}`)

  const rahulAttempt = rahul.submitted?.body?.data?.attempt
  check(
    'a submitted attempt is evaluated immediately',
    rahulAttempt?.status === 'EVALUATED',
    JSON.stringify(rahulAttempt),
  )
  check('marks are written back to the attempt', rahulAttempt?.obtainedMarks === 4, `got ${rahulAttempt?.obtainedMarks}`)

  // The second student gets everything right: 4 + 6 + 2 = 12.
  const test1 = await sitExam(tokens.otherStudent, examId, questionIds, { 0: 'B', 1: 'B', 2: 'B' })
  check('second student submitted', test1.submitted?.status === 200, `${test1.submitted?.status}`)
  check(
    'second attempt is evaluated immediately',
    test1.submitted?.body?.data?.attempt?.status === 'EVALUATED',
    JSON.stringify(test1.submitted?.body?.data?.attempt),
  )

  // Re-submitting must be a harmless no-op, not a second marking pass.
  const again = await call('POST', `/attempts/${rahul.attemptId}/submit`, { token: tokens.student })
  check(
    'a repeat submission is acknowledged, not re-run',
    again.status === 200 && again.body?.data?.alreadyFinalised === true,
    JSON.stringify(again.body),
  )

  // Staff view carries the PRD 8.12 output verbatim.
  const list = await call('GET', `/exams/${examId}/results`, { token: tokens.hod })
  check('HOD can read results', list.status === 200, `${list.status} ${list.body?.message}`)

  const rows = list.body?.data?.items ?? []
  check('both attempts produced a result', rows.length === 2, `got ${rows.length}`)

  const rahulRow = rows.find((row) => row.studentId === idOf(tokens.student.user) || row.student?.email === 'rahul@cse.edu')
  const test1Row = rows.find((row) => row.student?.email === 'test1@cse.edu')

  check('total questions recorded', rahulRow?.totalQuestions === 3, `got ${rahulRow?.totalQuestions}`)
  check('attempted questions recorded', rahulRow?.attemptedQuestions === 2, `got ${rahulRow?.attemptedQuestions}`)
  check('correct answers recorded', rahulRow?.correctAnswers === 1, `got ${rahulRow?.correctAnswers}`)
  check('incorrect answers recorded', rahulRow?.incorrectAnswers === 1, `got ${rahulRow?.incorrectAnswers}`)
  check('unanswered recorded', rahulRow?.unanswered === 1, `got ${rahulRow?.unanswered}`)
  check('obtained marks = correct marks only', rahulRow?.obtainedMarks === 4, `got ${rahulRow?.obtainedMarks}`)
  check('total marks come from the paper', rahulRow?.totalMarks === 12, `got ${rahulRow?.totalMarks}`)
  check('percentage computed', rahulRow?.percentage === 33.33, `got ${rahulRow?.percentage}`)
  check('below the pass mark is a FAIL', rahulRow?.resultStatus === 'FAIL', `got ${rahulRow?.resultStatus}`)
  check('a full paper is a PASS', test1Row?.resultStatus === 'PASS', `got ${test1Row?.resultStatus}`)
  check('nothing is published yet', rahulRow?.publishedAt == null, `got ${rahulRow?.publishedAt}`)

  check('ranking puts the full marks first', test1Row?.rank === 1 && rahulRow?.rank === 2,
    `ranks ${test1Row?.rank}/${rahulRow?.rank}`)

  const stats = list.body?.data?.stats
  check('highest marks reported', stats?.highest === 12, `got ${stats?.highest}`)
  check('lowest marks reported', stats?.lowest === 4, `got ${stats?.lowest}`)
  check('average marks reported', stats?.average === 8, `got ${stats?.average}`)
  check('pass percentage reported', stats?.passPercentage === 50, `got ${stats?.passPercentage}`)
  check('pass/fail counts reported', stats?.passCount === 1 && stats?.failCount === 1,
    `${stats?.passCount}/${stats?.failCount}`)

  return { examId, rahulAttemptId: rahul.attemptId }
}

/* ------------------------------------------------------------------ */
/* Negative marking (PRD 8.12)                                         */
/* ------------------------------------------------------------------ */

async function testNegativeMarking(tokens) {
  console.log('\n[negative marking]')

  const { examId, questionIds } = await buildExam(tokens.hod, {
    title: 'Phase 7 negative marking fixture',
    assignedGroups: [{ semester: 5, section: 'A' }],
    marks: [4],
    passingMarks: 6,
    negative: true,
  })

  // Wrong answer with a 2-mark penalty on a 4-mark question -> -2.
  const attempt = await sitExam(tokens.student, examId, questionIds, { 0: 'A' })
  check('attempt submitted', attempt.submitted?.status === 200, `${attempt.submitted?.status}`)

  const list = await call('GET', `/exams/${examId}/results`, { token: tokens.hod })
  const row = (list.body?.data?.items ?? [])[0]

  check('a wrong answer is penalised when negative marking is on',
    row?.obtainedMarks === -2, `got ${row?.obtainedMarks}`)
  check('penalty produces a negative percentage', row?.percentage === -50, `got ${row?.percentage}`)
  check('a penalised paper is a FAIL', row?.resultStatus === 'FAIL', `got ${row?.resultStatus}`)
}

/* ------------------------------------------------------------------ */
/* Access control (PRD 4 / 8.13)                                       */
/* ------------------------------------------------------------------ */

async function testAccessControl(tokens, fixture) {
  console.log('\n[access control]')

  const { examId, rahulAttemptId } = fixture
  const list = await call('GET', `/exams/${examId}/results`, { token: tokens.hod })
  const results = list.body?.data?.items ?? []
  const rahulResult = results.find((row) => row.student?.email === 'rahul@cse.edu')

  // Students: no staff reporting, and only ever their own result.
  const studentList = await call('GET', `/exams/${examId}/results`, { token: tokens.student })
  check('a student cannot read the staff result list',
    studentList.status === 403, `got ${studentList.status}`)

  const studentAnalysis = await call('GET', `/exams/${examId}/results/analysis`, { token: tokens.student })
  check('a student cannot read question analysis',
    studentAnalysis.status === 403, `got ${studentAnalysis.status}`)

  const studentEvaluate = await call('POST', `/exams/${examId}/results/evaluate`,
    { token: tokens.student, body: { recalculate: false } })
  check('a student cannot trigger evaluation',
    studentEvaluate.status === 403, `got ${studentEvaluate.status}`)

  const foreign = await call('GET', `/results/${rahulResult?.id}`, { token: tokens.otherStudent })
  check('another student cannot read someone else\'s result',
    foreign.status === 404, `got ${foreign.status}`)

  // Unpublished results are invisible to their own owner too.
  const ownUnpublished = await call('GET', `/results/${rahulResult?.id}`, { token: tokens.student })
  check('an unpublished result is refused to its owner',
    ownUnpublished.status === 403 && ownUnpublished.body?.code === 'RESULTS_NOT_PUBLISHED',
    `${ownUnpublished.status} ${ownUnpublished.body?.code}`)

  const mine = await call('GET', '/results/mine', { token: tokens.student })
  // Scoped to this examination: the shared database legitimately holds other
  // published results for the same student, and those are none of this
  // assertion's business.
  const mineForExam = (mine.body?.data?.items ?? []).filter((row) => row.examId === examId)
  check('a student sees no results before publication',
    mine.status === 200 && mineForExam.length === 0,
    JSON.stringify(mineForExam))

  // Faculty scoping: assigned faculty may read, anyone else may not.
  const assigned = await call('GET', `/exams/${examId}/results`, { token: tokens.faculty })
  check('assigned faculty can read results', assigned.status === 200, `got ${assigned.status}`)

  const unassignedExam = await buildExam(tokens.hod, {
    title: 'Phase 7 unassigned faculty fixture',
    assignedGroups: [{ semester: 5, section: 'A' }],
    marks: [4],
    passingMarks: 6,
    live: false,
  })
  const notAssigned = await call('GET', `/exams/${unassignedExam.examId}/results`, { token: tokens.faculty })
  check('unassigned faculty cannot read results',
    notAssigned.status === 403, `got ${notAssigned.status}`)

  // Publication is HOD-only even for the faculty who own the paper.
  const facultyPublish = await call('POST', `/exams/${examId}/results/publish`, { token: tokens.faculty })
  check('faculty cannot publish results',
    facultyPublish.status === 403, `got ${facultyPublish.status}`)

  // Staff cannot replay a student attempt route.
  const staffAttempt = await call('POST', `/exams/${examId}/attempts`, { token: tokens.hod })
  check('staff cannot start a student attempt', staffAttempt.status === 403, `got ${staffAttempt.status}`)

  return { rahulResultId: rahulResult?.id, rahulAttemptId }
}

/* ------------------------------------------------------------------ */
/* Question analysis (PRD 8.13)                                        */
/* ------------------------------------------------------------------ */

async function testAnalysis(tokens, fixture) {
  console.log('\n[question analysis]')

  const res = await call('GET', `/exams/${fixture.examId}/results/analysis`, { token: tokens.hod })
  check('analysis is readable by the HOD', res.status === 200, `${res.status} ${res.body?.message}`)

  const data = res.body?.data
  check('every paper question is analysed', data?.questions?.length === 3, `got ${data?.questions?.length}`)
  check('cohort size reported', data?.students === 2, `got ${data?.students}`)

  const first = data?.questions?.[0]
  check('correct responses counted', first?.correct === 2, `got ${first?.correct}`)
  check('correct rate reported', first?.correctRate === 100, `got ${first?.correctRate}`)
  check('option breakdown lists every option', first?.optionBreakdown?.length === 4,
    `got ${first?.optionBreakdown?.length}`)
  check('the answer key is visible to staff only',
    JSON.stringify(data).includes('"isCorrect":true'), 'expected a staff-side correctness flag')

  const second = data?.questions?.[1]
  check('a 6-mark question is attributed correctly', second?.marks === 6, `got ${second?.marks}`)
}

/* ------------------------------------------------------------------ */
/* Publication (PRD 8.13)                                              */
/* ------------------------------------------------------------------ */

async function testPublication(tokens, fixture, ids) {
  console.log('\n[publication]')

  const { examId } = fixture

  // The window is still open, so results must not be releasable yet.
  const early = await call('POST', `/exams/${examId}/results/publish`, { token: tokens.hod })
  check('a running examination cannot have results published',
    early.status === 400 && early.body?.code === 'EXAM_NOT_COMPLETED',
    `${early.status} ${early.body?.code}`)

  const completed = await call('POST', `/exams/${examId}/complete`, { token: tokens.hod })
  check('the examination can be completed', completed.status === 200, `${completed.status} ${completed.body?.message}`)

  const published = await call('POST', `/exams/${examId}/results/publish`, { token: tokens.hod })
  check('HOD publishes the results', published.status === 200, `${published.status} ${published.body?.message}`)
  check('both results were released', published.body?.data?.released === 2,
    `got ${published.body?.data?.released}`)
  check('the examination moves to RESULTS_PUBLISHED',
    published.body?.data?.status === 'RESULTS_PUBLISHED', `got ${published.body?.data?.status}`)

  // Students can now read their own result.
  const mine = await call('GET', '/results/mine', { token: tokens.student })
  const publishedForExam = (mine.body?.data?.items ?? []).filter((row) => row.examId === examId)
  check('the student sees one published result',
    mine.status === 200 && publishedForExam.length === 1,
    JSON.stringify(publishedForExam.length))
  const listItem = publishedForExam[0]
  check('the list carries the score', listItem?.obtainedMarks === 4 && listItem?.percentage === 33.33,
    `${listItem?.obtainedMarks}/${listItem?.percentage}`)
  check('the list carries pass/fail', listItem?.resultStatus === 'FAIL', `got ${listItem?.resultStatus}`)

  const detail = await call('GET', `/results/${ids.rahulResultId}`, { token: tokens.student })
  check('the student can open their result', detail.status === 200, `${detail.status} ${detail.body?.message}`)

  const detailText = JSON.stringify(detail.body)
  check('the result includes the student\'s own recorded answers',
    Array.isArray(detail.body?.data?.answers) && detail.body.data.answers.length === 3,
    `got ${detail.body?.data?.answers?.length}`)
  check('the answer key is never returned to a student',
    !detailText.includes('correctOptionId') && !detailText.includes('explanation'), 'leaked the key')
  check('the result reports rank', detail.body?.data?.rank === 2, `got ${detail.body?.data?.rank}`)
  check('the result reports pass/fail', detail.body?.data?.resultStatus === 'FAIL',
    `got ${detail.body?.data?.resultStatus}`)

  // Hold pulls them back out.
  const held = await call('POST', `/exams/${examId}/results/hold`, { token: tokens.hod })
  check('HOD can hold results', held.status === 200 && held.body?.data?.held === 2,
    `${held.status} ${JSON.stringify(held.body?.data)}`)

  const afterHold = await call('GET', '/results/mine', { token: tokens.student })
  const heldForExam = (afterHold.body?.data?.items ?? []).filter((row) => row.examId === examId)
  check('held results disappear from the student',
    heldForExam.length === 0, JSON.stringify(heldForExam.length))

  const afterHoldDetail = await call('GET', `/results/${ids.rahulResultId}`, { token: tokens.student })
  check('held results cannot be opened directly',
    afterHoldDetail.status === 403 && afterHoldDetail.body?.code === 'RESULTS_NOT_PUBLISHED',
    `${afterHoldDetail.status} ${afterHoldDetail.body?.code}`)

  const heldExam = await call('GET', `/exams/${examId}`, { token: tokens.hod })
  check('the examination no longer claims results are out',
    heldExam.body?.data?.status === 'COMPLETED', `got ${heldExam.body?.data?.status}`)

  // ...and can be released again.
  const republished = await call('POST', `/exams/${examId}/results/publish`, { token: tokens.hod })
  check('results can be re-released', republished.status === 200 && republished.body?.data?.released === 2,
    `${republished.status} ${JSON.stringify(republished.body?.data)}`)

  const restored = await call('GET', '/results/mine', { token: tokens.student })
  const restoredForExam = (restored.body?.data?.items ?? []).filter((row) => row.examId === examId)
  check('the student sees them again', restoredForExam.length === 1,
    JSON.stringify(restoredForExam.length))
}

/* ------------------------------------------------------------------ */
/* Export and recalculation (PRD 8.13 / 8.14)                          */
/* ------------------------------------------------------------------ */

async function testExportAndRecalculation(tokens, fixture) {
  console.log('\n[export & recalculation]')

  const csv = await call('GET', `/exams/${fixture.examId}/results/export`, { token: tokens.hod })
  check('CSV export succeeds', csv.status === 200, `${csv.status}`)
  check('CSV has the right content type',
    String(csv.headers['content-type']).includes('text/csv'), `${csv.headers['content-type']}`)
  check('CSV is offered as a download',
    String(csv.headers['content-disposition']).includes('attachment'), `${csv.headers['content-disposition']}`)

  const lines = csv.text.trim().split('\r\n')
  check('CSV has a header plus one row per student', lines.length === 3, `got ${lines.length}`)
  check('CSV header names the reported columns', lines[0].includes('"Rank"') && lines[0].includes('"Percentage"'),
    lines[0])
  check('CSV contains both students', csv.text.includes('rahul@cse.edu') && csv.text.includes('test1@cse.edu'))

  const before = await call('GET', `/exams/${fixture.examId}/results`, { token: tokens.hod })
  const beforeMarks = (before.body?.data?.items ?? []).map((row) => row.obtainedMarks).sort()

  const recalc = await call('POST', `/exams/${fixture.examId}/results/evaluate`,
    { token: tokens.hod, body: { recalculate: true } })
  check('recalculation runs', recalc.status === 200, `${recalc.status} ${recalc.body?.message}`)
  check('every attempt was re-graded', recalc.body?.data?.evaluated === 2,
    `got ${recalc.body?.data?.evaluated}`)
  check('nothing was left unmarked', recalc.body?.data?.stillPending === 0,
    `got ${recalc.body?.data?.stillPending}`)

  const after = await call('GET', `/exams/${fixture.examId}/results`, { token: tokens.hod })
  const afterMarks = (after.body?.data?.items ?? []).map((row) => row.obtainedMarks).sort()
  check('recalculation is idempotent', JSON.stringify(beforeMarks) === JSON.stringify(afterMarks),
    `${JSON.stringify(beforeMarks)} vs ${JSON.stringify(afterMarks)}`)

  const republished = await call('GET', '/results/mine', { token: tokens.student })
  const stillPublished = (republished.body?.data?.items ?? []).filter((row) => row.examId === fixture.examId)
  check('recalculation does not un-publish released results',
    stillPublished.length === 1, JSON.stringify(stillPublished.length))
}

/* ------------------------------------------------------------------ */
/* Audit (PRD 8.16)                                                    */
/* ------------------------------------------------------------------ */

async function testAudit() {
  console.log('\n[audit]')

  const expected = ['RESULTS_PUBLISHED', 'RESULTS_HELD', 'RESULTS_RECALCULATED']

  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15_000 })

    const rows = await mongoose.connection.db
      .collection('auditlogs')
      .aggregate([
        { $match: { action: { $in: expected }, createdAt: { $gte: runStartedAt } } },
        { $group: { _id: '$action', n: { $sum: 1 } } },
      ])
      .toArray()

    const counts = Object.fromEntries(rows.map((row) => [row._id, row.n]))
    for (const action of expected) {
      check(`audit: ${action} recorded this run`, (counts[action] ?? 0) > 0, `count=${counts[action] ?? 0}`)
    }
  } catch (error) {
    check('audit: database reachable', false, error.message)
  } finally {
    await mongoose.disconnect().catch(() => {})
  }
}

/* ------------------------------------------------------------------ */

async function cleanup(hodToken) {
  for (const id of createdQuestionIds) {
    await call('DELETE', `/questions/${id}`, { token: hodToken })
  }
  for (const id of createdExamIds) {
    await call('POST', `/exams/${id}/cancel`, { token: hodToken })
  }

  // Cancelling an examination hides its results from students, but the rows
  // themselves would pile up across runs — remove them so the suite leaves
  // the database as it found it.
  if (createdExamIds.length === 0) return
  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15_000 })
    const examIds = createdExamIds.filter(Boolean).map((id) => new mongoose.Types.ObjectId(id))
    const attempts = await mongoose.connection.db
      .collection('attempts')
      .find({ examId: { $in: examIds } })
      .project({ _id: 1 })
      .toArray()
    const attemptIds = attempts.map((row) => row._id)

    if (attemptIds.length) {
      await mongoose.connection.db.collection('studentanswers').deleteMany({ attemptId: { $in: attemptIds } })
      await mongoose.connection.db.collection('attempts').deleteMany({ _id: { $in: attemptIds } })
    }
    await mongoose.connection.db.collection('results').deleteMany({ examId: { $in: examIds } })
    await mongoose.connection.db.collection(ExamQuestion.collection.name).deleteMany({ examId: { $in: examIds } })
    // A RESULTS_PUBLISHED examination cannot be cancelled (the lifecycle
    // forbids it), so teardown removes the fixture document outright.
    await mongoose.connection.db.collection('exams').deleteMany({ _id: { $in: examIds } })
  } catch (error) {
    console.log(`  note cleanup could not purge fixtures: ${error.message}`)
  } finally {
    await mongoose.disconnect().catch(() => {})
  }
}

async function main() {
  const hod = await login('hod@cse.edu', 'Hod@Exam2026')
  const faculty = await login('priya@cse.edu', 'Faculty@2026')
  const student = await login('rahul@cse.edu', 'Student@2026')
  const other = await login('test1@cse.edu', 'TestPass@2026')

  const tokens = {
    hod: hod.token,
    faculty: faculty.token,
    student: student.token,
    otherStudent: other.token,
    studentUser: student.user,
  }

  // Assign to BOTH seeded groups so two students can sit the same paper and
  // ranking, pass percentage and averages are all exercised for real.
  const fixture = await buildExam(hod.token, {
    title: 'Phase 7 evaluation fixture',
    assignedGroups: [
      { semester: 5, section: 'A' },
      { semester: 5, section: 'B' },
    ],
    marks: [4, 6, 2],
    passingMarks: 6,
    facultyIds: [idOf(faculty.user)],
  })

  check('fixture examination published', fixture.published.status === 200,
    `${fixture.published.status} ${fixture.published.body?.message}`)
  check('fixture paper attached', fixture.attach.body?.data?.added === 3,
    `${JSON.stringify(fixture.attach.body?.data)}`)

  const evaluated = await testEvaluation(tokens, fixture)
  await testNegativeMarking(tokens)
  const ids = await testAccessControl(tokens, { ...fixture, rahulAttemptId: evaluated.rahulAttemptId })
  await testAnalysis(tokens, fixture)
  await testPublication(tokens, fixture, ids)
  await testExportAndRecalculation(tokens, fixture)
  await testAudit()

  await cleanup(hod.token)

  console.log(`\n${passes} passed, ${failures} failed`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
