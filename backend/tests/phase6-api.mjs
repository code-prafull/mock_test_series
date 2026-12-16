/**
 * Phase 6 API regression — real-time monitoring (PRD 8.11 / Phase 6).
 *
 * Run with:  npm run test:phase6   (backend must be running on :5000)
 *
 * Pure Node (fetch + socket.io-client), no test framework. Exits non-zero on
 * any failure so it is usable from CI later. Fixtures are cancelled again at
 * the end, so the run is repeatable.
 */

import mongoose from 'mongoose'
import { io as connectSocket } from 'socket.io-client'

// Loads and validates backend/.env, same as the server does.
import '../src/config/env.js'
import { ExamQuestion } from '../src/modules/exams/examPaper.model.js'

const BASE = process.env.API_BASE ?? 'http://localhost:5000/api/v1'
const SOCKET_ORIGIN = BASE.replace(/\/api\/v1\/?$/, '')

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
/* Socket helpers                                                      */
/* ------------------------------------------------------------------ */

function openSocket(token) {
  return connectSocket(SOCKET_ORIGIN, {
    path: '/socket.io',
    auth: token ? { token } : {},
    reconnection: false,
    timeout: 5_000,
  })
}

/** Resolves with the first matching event, or null when nothing arrives. */
function once(socket, event, ms = 4_000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      socket.off(event, onEvent)
      resolve(null)
    }, ms)
    function onEvent(payload) {
      clearTimeout(timer)
      resolve(payload)
    }
    socket.once(event, onEvent)
  })
}

function connected(socket, ms = 5_000) {
  if (socket.connected) return Promise.resolve(true)
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), ms)
    socket.once('connect', () => {
      clearTimeout(timer)
      resolve(true)
    })
    socket.once('connect_error', () => {
      clearTimeout(timer)
      resolve(false)
    })
  })
}

function joinRoom(socket, examId, ms = 4_000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms)
    socket.emit('monitor:join', { examId }, (ack) => {
      clearTimeout(timer)
      resolve(ack)
    })
  })
}

function closed(socket) {
  return new Promise((resolve) => {
    if (!socket.connected) return resolve(true)
    socket.once('disconnect', () => resolve(true))
    socket.close()
    setTimeout(() => resolve(false), 3_000)
  })
}

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

async function createQuestion(token, overrides = {}) {
  const res = await call('POST', '/questions', {
    token,
    body: {
      questionText: 'Which data structure is FIFO?',
      options: [
        { id: 'A', text: 'Stack' },
        { id: 'B', text: 'Queue' },
        { id: 'C', text: 'Tree' },
        { id: 'D', text: 'Graph' },
      ],
      correctOptionId: 'B',
      marks: 4,
      difficulty: 'EASY',
      subject: 'Data Structures',
      topic: 'Monitoring fixture',
      ...overrides,
    },
  })
  const id = idOf(res.body?.data)
  if (id) createdQuestionIds.push(id)
  return id
}

async function createLiveExam(hodToken, { title, assignedGroups, facultyIds = [] }) {
  const start = new Date(Date.now() - 15 * 60_000)
  const end = new Date(Date.now() + 180 * 60_000)

  const examRes = await call('POST', '/exams', {
    token: hodToken,
    body: {
      title,
      duration: 30,
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      totalMarks: 8,
      passingMarks: 4,
      assignedGroups,
      facultyIds,
    },
  })
  const examId = idOf(examRes.body?.data)
  if (examId) createdExamIds.push(examId)

  const questionIds = []
  for (let i = 0; i < 2; i += 1) questionIds.push(await createQuestion(hodToken, { topic: title }))

  await call('POST', `/exams/${examId}/questions`, { token: hodToken, body: { questionIds } })
  await call('POST', `/exams/${examId}/publish`, { token: hodToken })
  await call('POST', `/exams/${examId}/start`, { token: hodToken })

  return { examId, questionIds }
}

/* ------------------------------------------------------------------ */
/* Monitoring REST (PRD 8.11)                                          */
/* ------------------------------------------------------------------ */

async function testMonitoringRest(tokens, fixture) {
  console.log('\n[monitoring rest]')

  const { examId } = fixture

  const room = await call('GET', `/exams/${examId}/monitoring`, { token: tokens.hod })
  check('HOD can open the monitoring room', room.status === 200, `${room.status} ${room.body?.message}`)

  // Every candidate entitled to sit the paper, not a hand-picked count: the
  // seeded groups contain more students than the fixtures assume.
  const expected = room.body?.data?.summary?.expected ?? 0
  const rows = room.body?.data?.students ?? []
  check('every assigned candidate is listed', expected >= 2 && rows.length === expected,
    `expected=${expected} rows=${rows.length}`)
  check('nobody has started yet', room.body?.data?.summary?.notStarted === expected,
    `got ${room.body?.data?.summary?.notStarted}`)
  check('nobody is online yet', room.body?.data?.summary?.online === 0,
    `got ${room.body?.data?.summary?.online}`)
  check('the room contains the candidate who will sit it',
    rows.some((row) => row.name === 'Rahul Kumar'), JSON.stringify(rows.map((row) => row.name)))

  check('rows carry the identity the invigilator needs',
    rows.every((row) => row.name && row.rollNumber && row.semester && row.section),
    JSON.stringify(rows[0]))
  check('an unstarted candidate reports no server clock',
    rows.every((row) => row.status === 'NOT_STARTED' && row.remainingSeconds === null),
    JSON.stringify(rows[0]))

  // Filters.
  const filtered = await call('GET', `/exams/${examId}/monitoring?status=NOT_STARTED`, { token: tokens.hod })
  check('status filter narrows the room', filtered.body?.data?.students?.length === expected,
    `got ${filtered.body?.data?.students?.length} want ${expected}`)

  const searched = await call('GET', `/exams/${examId}/monitoring?q=rahul`, { token: tokens.hod })
  check('name search finds a candidate', searched.body?.data?.students?.length === 1,
    `got ${searched.body?.data?.students?.length}`)

  const onlineOnly = await call('GET', `/exams/${examId}/monitoring?online=true`, { token: tokens.hod })
  check('online filter starts empty', onlineOnly.body?.data?.students?.length === 0,
    `got ${onlineOnly.body?.data?.students?.length}`)

  const summary = await call('GET', `/exams/${examId}/monitoring/summary`, { token: tokens.hod })
  check('summary endpoint returns counts only',
    summary.status === 200 &&
      summary.body?.data?.summary?.expected === expected &&
      summary.body?.data?.summary?.notStarted === expected,
    JSON.stringify(summary.body?.data?.summary))

  // Access control: students never watch, and neither does unassigned faculty.
  const studentRead = await call('GET', `/exams/${examId}/monitoring`, { token: tokens.student })
  check('a student cannot open the monitoring room',
    studentRead.status === 403, `got ${studentRead.status}`)

  const studentSummary = await call('GET', `/exams/${examId}/monitoring/summary`, { token: tokens.student })
  check('a student cannot read the summary',
    studentSummary.status === 403, `got ${studentSummary.status}`)

  const outsider = await buildExam(tokens.hod, {
    title: 'Phase 6 outsider fixture',
    assignedGroups: [{ semester: 5, section: 'A' }],
  })
  const notAssigned = await call('GET', `/exams/${outsider}/monitoring`, { token: tokens.faculty })
  check('unassigned faculty cannot watch someone else\'s paper',
    notAssigned.status === 403, `got ${notAssigned.status}`)

  const assigned = await call('GET', `/exams/${examId}/monitoring`, { token: tokens.faculty })
  check('assigned faculty can watch their own paper',
    assigned.status === 200, `got ${assigned.status}`)

  return { outsiderExamId: outsider }
}

async function buildExam(hodToken, { title, assignedGroups }) {
  const start = new Date(Date.now() - 15 * 60_000)
  const end = new Date(Date.now() + 180 * 60_000)
  const res = await call('POST', '/exams', {
    token: hodToken,
    body: {
      title,
      duration: 30,
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      totalMarks: 4,
      passingMarks: 4,
      assignedGroups,
    },
  })
  const examId = idOf(res.body?.data)
  if (examId) createdExamIds.push(examId)
  return examId
}

/* ------------------------------------------------------------------ */
/* Socket layer (PRD Phase 6)                                          */
/* ------------------------------------------------------------------ */

async function testSockets(tokens, fixture) {
  console.log('\n[sockets]')

  const { examId } = fixture

  // 1 — no token, no socket.
  const anonymous = openSocket(null)
  const anonConnected = await connected(anonymous)
  check('an anonymous socket is refused', anonConnected === false, `connected=${anonConnected}`)
  await closed(anonymous)

  // 2 — a student may connect, but may not join the invigilator's room.
  const studentSocket = openSocket(tokens.student)
  check('a student socket connects', await connected(studentSocket))
  const studentJoin = await joinRoom(studentSocket, examId)
  check('a student cannot join the monitoring room',
    studentJoin?.ok === false && studentJoin?.code === 'FORBIDDEN',
    JSON.stringify(studentJoin))

  // 3 — staff connect and join.
  const staffSocket = openSocket(tokens.hod)
  check('a staff socket connects', await connected(staffSocket))

  const joined = await joinRoom(staffSocket, examId)
  check('the HOD joins the exam room', joined?.ok === true, JSON.stringify(joined))
  check('the join ack reports who is already online',
    Array.isArray(joined?.online) && joined.online.length === 0, JSON.stringify(joined))

  // 4 — presence: the student announces themselves, the room is told.
  const presenceWatch = once(staffSocket, 'presence:update')
  studentSocket.emit('presence:join', { examId })
  const presence = await presenceWatch
  check('the room is told when a candidate comes online',
    presence != null && presence.count === 1 && Array.isArray(presence.online),
    JSON.stringify(presence))

  const afterPresence = await call('GET', `/exams/${examId}/monitoring`, { token: tokens.hod })
  const rahulRow = (afterPresence.body?.data?.students ?? []).find(
    (row) => row.name === 'Rahul Kumar',
  )
  check('REST monitoring sees the live presence',
    rahulRow?.online === true, JSON.stringify(rahulRow))
  check('summary counts the online candidate',
    afterPresence.body?.data?.summary?.online === 1,
    `got ${afterPresence.body?.data?.summary?.online}`)

  // 5 — the attempt lifecycle reaches the room.
  const startedWatch = once(staffSocket, 'attempt:started')
  const started = await call('POST', `/exams/${examId}/attempts`, { token: tokens.student })
  const attemptId = idOf(started.body?.data?.attempt)
  check('the student starts an attempt', started.status === 201 && Boolean(attemptId),
    `${started.status} ${JSON.stringify(started.body?.data)?.slice(0, 120)}`)

  const startedEvent = await startedWatch
  check('the room learns the attempt started',
    startedEvent != null && startedEvent.attemptId === attemptId,
    JSON.stringify(startedEvent))

  const questionIds = fixture.questionIds
  const savedWatch = once(staffSocket, 'answer:saved')
  await call('PUT', `/attempts/${attemptId}/answers/${questionIds[0]}`, {
    token: tokens.student,
    body: { selectedOptionId: 'B' },
  })
  const savedEvent = await savedWatch
  check('the room learns an answer was saved',
    savedEvent != null && savedEvent.answeredCount === 1, JSON.stringify(savedEvent))

  // An identical retry must not spam the room.
  const duplicateWatch = once(staffSocket, 'answer:saved', 1_200)
  await call('PUT', `/attempts/${attemptId}/answers/${questionIds[0]}`, {
    token: tokens.student,
    body: { selectedOptionId: 'B' },
  })
  const duplicateEvent = await duplicateWatch
  check('a duplicate save is not pushed again', duplicateEvent == null, JSON.stringify(duplicateEvent))

  const submittedWatch = once(staffSocket, 'attempt:submitted')
  const submitted = await call('POST', `/attempts/${attemptId}/submit`, { token: tokens.student })
  check('the student submits', submitted.status === 200, `${submitted.status}`)
  const submittedEvent = await submittedWatch
  check('the room learns about the submission',
    submittedEvent != null && submittedEvent.attemptId === attemptId,
    JSON.stringify(submittedEvent))

  const final = await call('GET', `/exams/${examId}/monitoring`, { token: tokens.hod })
  const finalRow = (final.body?.data?.students ?? []).find((row) => row.studentId === rahulRow?.studentId)
  check('the submitted candidate leaves the in-progress band',
    finalRow?.status === 'EVALUATED' && finalRow?.remainingSeconds === null,
    JSON.stringify(finalRow))
  check('the finished candidate stops counting as online once they leave',
    final.body?.data?.summary?.inProgress === 0, `got ${final.body?.data?.summary?.inProgress}`)

  // Leaving the room is explicit and the counts follow.
  const leaveWatch = once(staffSocket, 'presence:update', 4_000)
  studentSocket.emit('presence:leave', { examId })
  const left = await leaveWatch
  check('the room is told when a candidate goes offline',
    left != null && left.count === 0, JSON.stringify(left))

  await closed(studentSocket)
  await closed(staffSocket)

  return { attemptId }
}

/* ------------------------------------------------------------------ */
/* Audit (PRD 8.16)                                                    */
/* ------------------------------------------------------------------ */

async function testAudit() {
  console.log('\n[audit]')

  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15_000 })

    const rows = await mongoose.connection.db
      .collection('auditlogs')
      .aggregate([
        { $match: { action: { $in: ['ATTEMPT_STARTED', 'ATTEMPT_SUBMITTED'] }, createdAt: { $gte: runStartedAt } } },
        { $group: { _id: '$action', n: { $sum: 1 } } },
      ])
      .toArray()

    const counts = Object.fromEntries(rows.map((row) => [row._id, row.n]))
    for (const action of ['ATTEMPT_STARTED', 'ATTEMPT_SUBMITTED']) {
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
  }

  // Assigned to both seeded groups so two candidates are expected in the room.
  const fixture = await createLiveExam(hod.token, {
    title: 'Phase 6 monitoring fixture',
    assignedGroups: [
      { semester: 5, section: 'A' },
      { semester: 5, section: 'B' },
    ],
    facultyIds: [idOf(faculty.user)],
  })
  check('fixture examination is LIVE', Boolean(fixture.examId) && fixture.questionIds.length === 2,
    JSON.stringify(fixture))

  await testMonitoringRest(tokens, fixture)
  await testSockets(tokens, fixture)
  await testAudit()

  await cleanup(hod.token)

  console.log(`\n${passes} passed, ${failures} failed`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
