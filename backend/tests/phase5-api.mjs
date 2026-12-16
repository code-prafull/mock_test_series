/**
 * Phase 5 API regression — the examination engine (PRD 8.9 / 8.10 / 10.6 / 10.7).
 *
 * Run with:  npm run test:phase5   (backend must be running on :5000)
 *
 * Pure Node (fetch), no test framework. Exits non-zero on any failure so it
 * is usable from CI later. Fixtures are cancelled again at the end, so the
 * run is repeatable.
 */

import mongoose from 'mongoose'

// Loads and validates backend/.env, same as the server does.
import '../src/config/env.js'

const BASE = process.env.API_BASE ?? 'http://localhost:5000/api/v1'

/** Captured before the first request so audit assertions ignore stale rows. */
const runStartedAt = new Date()

let failures = 0
let passes = 0

/** Exams and questions this run created, cleaned up at the end. */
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
    /* non-JSON response */
  }
  return { status: res.status, body: json }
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
      topic: 'Engine fixture',
      ...overrides,
    },
  })
  const id = idOf(res.body?.data)
  if (id) createdQuestionIds.push(id)
  return { res, id }
}

/**
 * A LIVE examination the given group can sit: window already open, paper
 * attached, published and transitioned to LIVE.
 */
async function createLiveExam(hodToken, { title, assignedGroups, duration = 30, marks = [4, 6] }) {
  const start = new Date(Date.now() - 15 * 60_000)
  const end = new Date(Date.now() + 180 * 60_000)

  const examRes = await call('POST', '/exams', {
    token: hodToken,
    body: {
      title,
      duration,
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      totalMarks: marks.reduce((sum, value) => sum + value, 0),
      passingMarks: 1,
      assignedGroups,
    },
  })
  const examId = idOf(examRes.body?.data)
  if (examId) createdExamIds.push(examId)

  const questionIds = []
  for (const value of marks) {
    const { id } = await createQuestion(hodToken, { marks: value, topic: title })
    questionIds.push(id)
  }

  await call('POST', `/exams/${examId}/questions`, {
    token: hodToken,
    body: { questionIds },
  })
  await call('POST', `/exams/${examId}/publish`, { token: hodToken })

  return { examId, questionIds }
}

async function goLive(hodToken, examId) {
  return call('POST', `/exams/${examId}/start`, { token: hodToken })
}

/* ------------------------------------------------------------------ */
/* Access control                                                      */
/* ------------------------------------------------------------------ */

async function testAccessControl(tokens, { examId }) {
  console.log('\n[access]')

  const hodStart = await call('POST', `/exams/${examId}/attempts`, { token: tokens.hod })
  check('HOD cannot sit an examination', hodStart.status === 403, `got ${ hodStart.status}`)

  const facultyStart = await call('POST', `/exams/${examId}/attempts`, { token: tokens.faculty })
  check('faculty cannot sit an examination', facultyStart.status === 403, `got ${facultyStart.status}`)

  const hodDash = await call('GET', '/attempts/available', { token: tokens.hod })
  check('HOD has no student dashboard', hodDash.status === 403, `got ${hodDash.status}`)

  const facultyDash = await call('GET', '/attempts/available', { token: tokens.faculty })
  check('faculty has no student dashboard', facultyDash.status === 403, `got ${facultyDash.status}`)

  const anonymous = await call('GET', '/attempts/available')
  check('an anonymous request is rejected', anonymous.status === 401, `got ${anonymous.status}`)
}

/* ------------------------------------------------------------------ */
/* Availability and assignment                                         */
/* ------------------------------------------------------------------ */

async function testAvailability(hodToken, studentToken, { group, otherGroup }) {
  console.log('\n[availability]')

  // A draft examination is not sittable.
  const draft = await call('POST', '/exams', {
    token: hodToken,
    body: {
      title: 'Phase 5 draft fixture',
      duration: 30,
      startTime: new Date(Date.now() - 10 * 60_000).toISOString(),
      endTime: new Date(Date.now() + 60 * 60_000).toISOString(),
      totalMarks: 4,
      passingMarks: 1,
      assignedGroups: [group],
    },
  })
  const draftId = idOf(draft.body?.data)
  if (draftId) createdExamIds.push(draftId)

  const draftStart = await call('POST', `/exams/${draftId}/attempts`, { token: studentToken })
  check(
    'a DRAFT examination cannot be sat',
    draftStart.status === 409 && draftStart.body?.code === 'EXAM_NOT_AVAILABLE',
    `${draftStart.status} ${draftStart.body?.code}`,
  )

  // Published but still SCHEDULED.
  const { examId: scheduledId, questionIds } = await createLiveExam(hodToken, {
    title: 'Phase 5 scheduled fixture',
    assignedGroups: [group],
    marks: [4],
  })
  const scheduledStart = await call('POST', `/exams/${scheduledId}/attempts`, { token: studentToken })
  check(
    'a SCHEDULED examination cannot be sat',
    scheduledStart.status === 409 && scheduledStart.body?.code === 'EXAM_NOT_AVAILABLE',
    `${scheduledStart.status} ${scheduledStart.body?.code}`,
  )

  // Assigned to a different semester/section than the student.
  const wrongGroup = await call('POST', '/exams', {
    token: hodToken,
    body: {
      title: 'Phase 5 unassigned fixture',
      duration: 30,
      startTime: new Date(Date.now() - 10 * 60_000).toISOString(),
      endTime: new Date(Date.now() + 60 * 60_000).toISOString(),
      totalMarks: 4,
      passingMarks: 1,
      assignedGroups: [otherGroup],
    },
  })
  const wrongGroupId = idOf(wrongGroup.body?.data)
  if (wrongGroupId) createdExamIds.push(wrongGroupId)
  await call('POST', `/exams/${wrongGroupId}/questions`, {
    token: hodToken,
    body: { questionIds },
  })
  await call('POST', `/exams/${wrongGroupId}/publish`, { token: hodToken })
  await goLive(hodToken, wrongGroupId)

  const notAssigned = await call('POST', `/exams/${wrongGroupId}/attempts`, { token: studentToken })
  check(
    'an exam assigned to another group is forbidden',
    notAssigned.status === 403,
    `got ${notAssigned.status} ${notAssigned.body?.message}`,
  )

  return { draftId, scheduledId, wrongGroupId }
}

/* ------------------------------------------------------------------ */
/* The engine                                                          */
/* ------------------------------------------------------------------ */

async function testEngine(tokens, { group }) {
  console.log('\n[engine]')

  const { examId, questionIds } = await createLiveExam(tokens.hod, {
    title: 'Phase 5 engine fixture',
    assignedGroups: [group],
  })
  const live = await goLive(tokens.hod, examId)
  check('fixture examination is LIVE', live.status === 200, `${live.status} ${live.body?.message}`)

  /* ---- start ---- */

  const started = await call('POST', `/exams/${examId}/attempts`, { token: tokens.student })
  check('attempt created', started.status === 201, `${started.status} ${started.body?.message}`)
  check('a fresh start is not a resume', started.body?.data?.resumed === false)

  const attemptId = started.body?.data?.attempt?.id
  const questions = started.body?.data?.questions ?? []
  check('the whole paper is delivered in order', questions.length === questionIds.length && questions[0]?.number === 1)
  check(
    'questions carry paper marks, not bank marks',
    typeof questions[0]?.marks === 'number' && typeof questions[0]?.negativeMarks === 'number',
  )
  check(
    'the answer key is withheld from the student',
    questions.every((q) => !('correctOptionId' in q) && !('explanation' in q)),
  )
  check(
    'no answer key anywhere in the payload',
    !JSON.stringify(started.body).includes('correctOptionId'),
  )
  check('an unanswered attempt reports zero answered', started.body?.data?.attempt?.answeredCount === 0)
  check('the resume payload starts with no answers', Object.keys(started.body?.data?.answers ?? {}).length === 0)

  const expiresAt = new Date(started.body?.data?.attempt?.expiresAt ?? 0).getTime()
  const remaining = (expiresAt - Date.now()) / 60_000
  check('expiry is server-computed from the duration', remaining > 29 && remaining <= 30.5, `${remaining.toFixed(2)} min`)
  check('the client clock is exposed for correction', typeof started.body?.data?.serverEpoch === 'number')

  /* ---- idempotent start / resume ---- */

  const again = await call('POST', `/exams/${examId}/attempts`, { token: tokens.student })
  check('starting again resumes the same attempt', again.status === 200 && again.body?.data?.attempt?.id === attemptId)
  check('the resume is flagged', again.body?.data?.resumed === true)

  /* ---- answer saving ---- */

  const qid = questions[0].id

  const first = await call('PUT', `/attempts/${attemptId}/answers/${qid}`, {
    token: tokens.student,
    body: { selectedOptionId: 'B' },
  })
  check(
    'an answer is saved and acknowledged',
    first.status === 200 && first.body?.data?.saved === true && first.body?.data?.version === 1,
    `${first.status} ${JSON.stringify(first.body?.data)}`,
  )
  check('the attempt counts the answer', first.body?.data?.answeredCount === 1)

  const retry = await call('PUT', `/attempts/${attemptId}/answers/${qid}`, {
    token: tokens.student,
    body: { selectedOptionId: 'B' },
  })
  check(
    'an identical retry is a no-op (idempotent)',
    retry.body?.data?.unchanged === true && retry.body?.data?.version === 1,
    JSON.stringify(retry.body?.data),
  )

  const changed = await call('PUT', `/attempts/${attemptId}/answers/${qid}`, {
    token: tokens.student,
    body: { selectedOptionId: 'C' },
  })
  check('changing an answer bumps the version', changed.body?.data?.version === 2)
  check('the changed selection is acknowledged', changed.body?.data?.selectedOptionId === 'C')

  const marked = await call('PUT', `/attempts/${attemptId}/answers/${qid}`, {
    token: tokens.student,
    body: { isMarkedForReview: true },
  })
  check(
    'mark-for-review keeps the selection',
    marked.body?.data?.selectedOptionId === 'C' && marked.body?.data?.isMarkedForReview === true,
    JSON.stringify(marked.body?.data),
  )
  check('marking alone does not bump the answer version', marked.body?.data?.version === 3)

  const cleared = await call('PUT', `/attempts/${attemptId}/answers/${qid}`, {
    token: tokens.student,
    body: { selectedOptionId: null },
  })
  check('clearing an answer is allowed', cleared.body?.data?.selectedOptionId === null)
  check('a cleared answer stops counting', cleared.body?.data?.answeredCount === 0)

  // Put a real answer back for the rest of the run.
  await call('PUT', `/attempts/${attemptId}/answers/${qid}`, {
    token: tokens.student,
    body: { selectedOptionId: 'B' },
  })

  const badOption = await call('PUT', `/attempts/${attemptId}/answers/${qid}`, {
    token: tokens.student,
    body: { selectedOptionId: 'Z' },
  })
  check('an option outside A-D is rejected', badOption.status === 400, `got ${badOption.status}`)

  const emptyBody = await call('PUT', `/attempts/${attemptId}/answers/${qid}`, {
    token: tokens.student,
    body: {},
  })
  check('an empty answer payload is rejected', emptyBody.status === 400, `got ${emptyBody.status}`)

  const { id: strayId } = await createQuestion(tokens.hod, { topic: 'Not on this paper' })
  const notOnPaper = await call('PUT', `/attempts/${attemptId}/answers/${strayId}`, {
    token: tokens.student,
    body: { selectedOptionId: 'A' },
  })
  check(
    'a question from another paper is refused',
    notOnPaper.status === 400 && notOnPaper.body?.code === 'QUESTION_NOT_ON_PAPER',
    `${notOnPaper.status} ${notOnPaper.body?.code}`,
  )

  /* ---- ownership ---- */

  const foreignRead = await call('GET', `/attempts/${attemptId}`, { token: tokens.otherStudent })
  check('another student cannot read the attempt', foreignRead.status === 403, `got ${foreignRead.status}`)

  const foreignWrite = await call('PUT', `/attempts/${attemptId}/answers/${qid}`, {
    token: tokens.otherStudent,
    body: { selectedOptionId: 'A' },
  })
  check('another student cannot write the attempt', foreignWrite.status === 403, `got ${foreignWrite.status}`)

  const staffRead = await call('GET', `/attempts/${attemptId}`, { token: tokens.hod })
  check('staff cannot replay a student attempt route', staffRead.status === 403, `got ${staffRead.status}`)

  const foreignSubmit = await call('POST', `/attempts/${attemptId}/submit`, { token: tokens.otherStudent })
  check('another student cannot submit the attempt', foreignSubmit.status === 403, `got ${foreignSubmit.status}`)

  /* ---- network recovery ---- */

  const recovered = await call('GET', `/attempts/${attemptId}`, { token: tokens.student })
  check('resume restores saved answers', recovered.body?.data?.answers?.[qid]?.selectedOptionId === 'B')
  check(
    'resume restores the review flag',
    recovered.body?.data?.answers?.[qid]?.isMarkedForReview === true,
  )
  check('resume restores the delivered paper', recovered.body?.data?.questions?.length === questionIds.length)

  const answerList = await call('GET', `/attempts/${attemptId}/answers`, { token: tokens.student })
  check('the answers endpoint lists saved rows', Array.isArray(answerList.body?.data) && answerList.body?.data.length >= 1)

  const questionList = await call('GET', `/attempts/${attemptId}/questions`, { token: tokens.student })
  check(
    'the questions endpoint also withholds the key',
    questionList.status === 200 && !JSON.stringify(questionList.body).includes('correctOptionId'),
  )

  const dash = await call('GET', '/attempts/available', { token: tokens.student })
  const active = dash.body?.data?.active ?? []
  const mine = active.find((exam) => exam.id === examId)
  check('the dashboard reports the running examination', Boolean(mine), JSON.stringify(dash.body?.data))
  check('the dashboard flags it as in progress', mine?.state === 'IN_PROGRESS' && mine?.canStart === true)
  check('the dashboard carries the attempt', mine?.attempt?.id === attemptId)

  /* ---- submission ---- */

  const submit = await call('POST', `/attempts/${attemptId}/submit`, { token: tokens.student })
  check('manual submission finalises the attempt', submit.status === 200 && submit.body?.data?.finalised === true, JSON.stringify(submit.body))
  check('the submission reason is recorded', submit.body?.data?.attempt?.submissionReason === 'MANUAL')
  check(
    'submission reports answered vs total',
    submit.body?.data?.answeredCount === 1 && submit.body?.data?.totalQuestions === questionIds.length,
    JSON.stringify(submit.body?.data),
  )

  const submitAgain = await call('POST', `/attempts/${attemptId}/submit`, { token: tokens.student })
  check('submission is idempotent', submitAgain.body?.data?.alreadyFinalised === true && submitAgain.body?.data?.finalised === false)

  const afterSubmit = await call('PUT', `/attempts/${attemptId}/answers/${qid}`, {
    token: tokens.student,
    body: { selectedOptionId: 'A' },
  })
  check(
    'answers after submission are refused',
    afterSubmit.status === 409 && afterSubmit.body?.code === 'ATTEMPT_CLOSED',
    `${afterSubmit.status} ${afterSubmit.body?.code}`,
  )

  const restart = await call('POST', `/exams/${examId}/attempts`, { token: tokens.student })
  check(
    'a completed attempt cannot be restarted',
    restart.status === 409 && restart.body?.code === 'ATTEMPT_ALREADY_COMPLETED',
    `${restart.status} ${restart.body?.code}`,
  )

  const postSubmitDash = await call('GET', '/attempts/available', { token: tokens.student })
  const completed = (postSubmitDash.body?.data?.completed ?? []).find((exam) => exam.id === examId)
  check('the dashboard moves it to completed', completed?.state === 'COMPLETED' && completed?.canStart === false)

  return { examId, attemptId, questionIds }
}

/* ------------------------------------------------------------------ */
/* Expiry                                                              */
/* ------------------------------------------------------------------ */

async function testExpiry(tokens, { group }) {
  console.log('\n[expiry]')

  const { examId, questionIds } = await createLiveExam(tokens.hod, {
    title: 'Phase 5 expiry fixture',
    assignedGroups: [group],
    duration: 1,
    marks: [4],
  })
  await goLive(tokens.hod, examId)

  const started = await call('POST', `/exams/${examId}/attempts`, { token: tokens.student })
  check('expiry fixture attempt created', started.status === 201, `${started.status}`)
  const attemptId = started.body?.data?.attempt?.id
  const qid = questionIds[0]

  await call('PUT', `/attempts/${attemptId}/answers/${qid}`, {
    token: tokens.student,
    body: { selectedOptionId: 'A' },
  })

  // Force the server deadline into the past — the browser clock is irrelevant,
  // so this is the only honest way to reach the expiry path in a fast test.
  let forced = false
  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15_000 })
    await mongoose.connection.db
      .collection('attempts')
      .updateOne({ _id: new mongoose.Types.ObjectId(attemptId) }, { $set: { expiresAt: new Date(Date.now() - 1000) } })
    forced = true
  } catch (error) {
    check('expiry fixture: database reachable', false, error.message)
  } finally {
    await mongoose.disconnect().catch(() => {})
  }
  check('the deadline was forced into the past', forced)

  const lateRead = await call('GET', `/attempts/${attemptId}`, { token: tokens.student })
  check(
    // Phase 7 marks an expired paper immediately, so the terminal state is
    // EVALUATED while `submissionReason` keeps recording WHY it ended.
    'reading after the deadline finalises and marks the attempt',
    lateRead.body?.data?.attempt?.status === 'EVALUATED' &&
      lateRead.body?.data?.attempt?.submissionReason === 'EXPIRED',
    JSON.stringify(lateRead.body?.data?.attempt),
  )

  const lateSave = await call('PUT', `/attempts/${attemptId}/answers/${qid}`, {
    token: tokens.student,
    body: { selectedOptionId: 'B' },
  })
  check(
    'answers after the deadline are refused',
    lateSave.status === 409 && lateSave.body?.code === 'ATTEMPT_EXPIRED',
    `${lateSave.status} ${lateSave.body?.code}`,
  )

  const lateSubmit = await call('POST', `/attempts/${attemptId}/submit`, { token: tokens.student })
  check(
    'submitting after the deadline keeps the expiry reason',
    lateSubmit.body?.data?.attempt?.status === 'EVALUATED' &&
      lateSubmit.body?.data?.attempt?.submissionReason === 'EXPIRED',
    JSON.stringify(lateSubmit.body?.data?.attempt),
  )

  const lateRestart = await call('POST', `/exams/${examId}/attempts`, { token: tokens.student })
  check('an expired attempt cannot be restarted', lateRestart.status === 409, `got ${lateRestart.status}`)
}

/* ------------------------------------------------------------------ */
/* Cleanup and audit                                                   */
/* ------------------------------------------------------------------ */

async function cleanup(hodToken) {
  for (const id of createdQuestionIds) {
    await call('DELETE', `/questions/${id}`, { token: hodToken })
  }
  for (const id of createdExamIds) {
    await call('POST', `/exams/${id}/cancel`, { token: hodToken })
  }
}

/** PRD 8.16 — attempt lifecycle actions must land in the audit log. */
async function testAudit() {
  console.log('\n[audit]')

  const expected = ['ATTEMPT_STARTED', 'ATTEMPT_SUBMITTED', 'ATTEMPT_EXPIRED']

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

async function main() {
  const hod = await login('hod@cse.edu', 'Hod@Exam2026')
  const faculty = await login('priya@cse.edu', 'Faculty@2026')
  const student = await login('rahul@cse.edu', 'Student@2026')
  const other = await login('test1@cse.edu', 'TestPass@2026')

  // Build the assignment from the seeded profile rather than hard-coding it,
  // so moving a fixture student to another section cannot silently break this.
  const profile = await call('GET', `/students/${idOf(student.user)}`, { token: hod.token })
  const semester = profile.body?.data?.semester
  const section = profile.body?.data?.section
  check('the sitting student has a semester and section', Boolean(semester && section), JSON.stringify(profile.body?.data))

  const group = { semester, section }
  const otherGroup = { semester, section: section === 'A' ? 'B' : 'A' }

  const tokens = {
    hod: hod.token,
    faculty: faculty.token,
    student: student.token,
    otherStudent: other.token,
  }

  const { examId } = await createLiveExam(hod.token, {
    title: 'Phase 5 access fixture',
    assignedGroups: [group],
    marks: [4],
  })

  await testAccessControl(tokens, { examId })
  await testAvailability(hod.token, student.token, { group, otherGroup })
  await testEngine(tokens, { group })
  await testExpiry(tokens, { group })

  await cleanup(hod.token)
  await testAudit()

  console.log(`\n${passes} passed, ${failures} failed`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((error) => {
  console.error('\nTest run aborted:', error)
  process.exit(1)
})
