/**
 * Phase 9 regression — in-app notifications (PRD 8.15).
 *
 * Run with:  npm run test:phase9   (backend must be running on :5000)
 *
 * Covers what the spec asks for:
 *
 *   - fan-out to the students the paper is assigned to, on publish / start /
 *     complete and on the results release;
 *   - the reminder's once-only claim (a second tick sends nothing);
 *   - the inbox: listing, unread count, pagination, mark one / mark all;
 *   - cross-user isolation — somebody else's id is a 404, never a 200.
 *
 * Pure Node (fetch) plus direct database assertions for the reminder claim,
 * same convention as the Phase 7 suite. Every fixture this run creates is
 * removed again, so the suite is repeatable against the shared dev database.
 */

import mongoose from 'mongoose'

// Loads and validates backend/.env, same as the server does.
import '../src/config/env.js'

import { ExamQuestion } from '../src/modules/exams/examPaper.model.js'
import { Exam } from '../src/modules/exams/exam.model.js'
import { Notification } from '../src/modules/notifications/notification.model.js'
import { User } from '../src/modules/users/user.model.js'
import { sendUpcomingReminders } from '../src/modules/notifications/notification.service.js'

const BASE = process.env.API_BASE ?? 'http://localhost:5000/api/v1'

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
  return { status: res.status, body: json, text }
}

async function login(email, password) {
  const { status, body } = await call('POST', '/auth/login', { body: { email, password } })
  if (status !== 200) throw new Error(`login failed for ${email}: ${status}`)
  return { token: body.data.accessToken, user: body.data.user }
}

const idOf = (record) => record?.id ?? record?._id ?? null

/** Every notification this student holds for one examination, via the API. */
async function inboxFor(token, examId) {
  const res = await call('GET', '/notifications?limit=100', { token })
  const rows = res.body?.data ?? []
  return rows.filter((row) => row.examId === examId)
}

const typeOf = (rows, type) => rows.find((row) => row.type === type)

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

async function createQuestion(token, topic) {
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
      topic,
    },
  })
  const id = idOf(res.body?.data)
  if (id) createdQuestionIds.push(id)
  return id
}

/** Draft → attached paper → published, so the first fan-out has a trigger. */
async function buildExam(hodToken, { title, assignedGroups, startInMinutes = -15, duration = 30 }) {
  const start = new Date(Date.now() + startInMinutes * 60_000)
  const end = new Date(start.getTime() + duration * 60_000)

  const examRes = await call('POST', '/exams', {
    token: hodToken,
    body: {
      title,
      duration,
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      totalMarks: 4,
      passingMarks: 2,
      assignedGroups,
    },
  })
  const examId = idOf(examRes.body?.data)
  if (examId) createdExamIds.push(examId)

  const questionId = await createQuestion(hodToken, title)
  await call('POST', `/exams/${examId}/questions`, { token: hodToken, body: { questionIds: [questionId] } })

  return { examId, examRes }
}

/* ------------------------------------------------------------------ */
/* Fan-out (PRD 8.15)                                                  */
/* ------------------------------------------------------------------ */

async function testFanOut(tokens, groups) {
  console.log('\n[fan-out]')

  // Assigned to Rahul's group only, so the scope assertion below is real
  // whenever the two seeded students are in different sections.
  const { examId } = await buildExam(tokens.hod, {
    title: 'Phase 9 fan-out fixture',
    assignedGroups: [groups.rahul],
  })

  const published = await call('POST', `/exams/${examId}/publish`, { token: tokens.hod })
  check('publish succeeds', published.status === 200, `${published.status} ${published.body?.message}`)

  const rows = await inboxFor(tokens.student, examId)
  const announced = typeOf(rows, 'EXAM_ANNOUNCED')
  check('the assigned student is told the paper was announced', Boolean(announced),
    JSON.stringify(rows.map((row) => row.type)))
  check('the announcement carries readable copy', Boolean(announced?.title && announced?.body),
    JSON.stringify(announced))
  check('a fresh notification starts unread', announced?.isRead === false && announced?.readAt == null,
    JSON.stringify(announced))

  const badge = await call('GET', '/notifications/unread-count', { token: tokens.student })
  check('the unread badge counts it', (badge.body?.data?.unreadCount ?? 0) >= 1,
    JSON.stringify(badge.body?.data))

  if (String(groups.rahul.semester) !== String(groups.test1.semester)
    || groups.rahul.section !== groups.test1.section) {
    const otherRows = await inboxFor(tokens.otherStudent, examId)
    check('a student outside the assigned group is not fanned out',
      otherRows.length === 0, JSON.stringify(otherRows.map((row) => row.type)))
  } else {
    console.log('  note both seeded students share a group — scope check skipped')
  }

  // Lifecycle announcements ride the same fan-out (PRD 8.15).
  const started = await call('POST', `/exams/${examId}/start`, { token: tokens.hod })
  check('start succeeds', started.status === 200, `${started.status}`)

  const afterStart = await inboxFor(tokens.student, examId)
  check('starting the paper is announced', Boolean(typeOf(afterStart, 'EXAM_STARTED')),
    JSON.stringify(afterStart.map((row) => row.type)))

  const completed = await call('POST', `/exams/${examId}/complete`, { token: tokens.hod })
  check('complete succeeds', completed.status === 200, `${completed.status}`)

  const afterComplete = await inboxFor(tokens.student, examId)
  check('closing the paper is announced', Boolean(typeOf(afterComplete, 'EXAM_COMPLETED')),
    JSON.stringify(afterComplete.map((row) => row.type)))

  // The unique {userId, type, examId} index is what makes a replayed
  // transition unable to double-tell anyone.
  const duplicates = await Notification.aggregate([
    { $match: { examId: new mongoose.Types.ObjectId(examId) } },
    { $group: { _id: { userId: '$userId', type: '$type' }, n: { $sum: 1 } } },
    { $match: { n: { $gt: 1 } } },
  ])
  check('no student was told the same thing twice', duplicates.length === 0,
    JSON.stringify(duplicates))

  return examId
}

/* ------------------------------------------------------------------ */
/* Inbox (PRD 8.15)                                                    */
/* ------------------------------------------------------------------ */

async function testInbox(tokens) {
  console.log('\n[inbox]')

  const first = await call('GET', '/notifications?page=1&limit=2', { token: tokens.student })
  check('the inbox lists the caller\'s own rows', first.status === 200, `${first.status}`)
  check('the page is capped at the requested size',
    (first.body?.data ?? []).length <= 2, `got ${(first.body?.data ?? []).length}`)
  check('pagination sits beside the rows', first.body?.pagination?.page === 1
    && typeof first.body?.pagination?.total === 'number', JSON.stringify(first.body?.pagination))
  check('the unread count rides the same response',
    typeof first.body?.unreadCount === 'number', JSON.stringify(first.body?.unreadCount))

  const second = await call('GET', '/notifications?page=2&limit=2', { token: tokens.student })
  const firstIds = (first.body?.data ?? []).map((row) => row.id)
  const secondIds = (second.body?.data ?? []).map((row) => row.id)
  check('page two does not repeat page one',
    secondIds.every((id) => !firstIds.includes(id)),
    `${JSON.stringify(firstIds)} vs ${JSON.stringify(secondIds)}`)

  const unreadOnly = await call('GET', '/notifications?unreadOnly=true&limit=50', { token: tokens.student })
  check('unreadOnly hides rows already seen',
    (unreadOnly.body?.data ?? []).every((row) => row.isRead === false),
    JSON.stringify((unreadOnly.body?.data ?? []).map((row) => row.isRead)))

  // Mark one read: a double-click must not fail, and the badge must drop.
  const target = (unreadOnly.body?.data ?? [])[0]
  check('there was something unread to mark', Boolean(target), 'inbox was empty')

  if (target) {
    const before = (await call('GET', '/notifications/unread-count', { token: tokens.student }))
      .body?.data?.unreadCount ?? 0

    const read = await call('PATCH', `/notifications/${target.id}/read`, { token: tokens.student })
    check('marking one read succeeds', read.status === 200, `${read.status} ${read.body?.message}`)
    check('the row comes back marked', read.body?.data?.isRead === true && Boolean(read.body?.data?.readAt),
      JSON.stringify(read.body?.data))

    const again = await call('PATCH', `/notifications/${target.id}/read`, { token: tokens.student })
    check('marking the same row again is a no-op, not an error',
      again.status === 200, `${again.status} ${again.body?.message}`)

    const after = (await call('GET', '/notifications/unread-count', { token: tokens.student }))
      .body?.data?.unreadCount ?? 0
    check('the badge drops by exactly one', after === before - 1, `${before} -> ${after}`)
  }

  const all = await call('POST', '/notifications/read-all', { token: tokens.student })
  check('mark all succeeds', all.status === 200, `${all.status} ${all.body?.message}`)

  const zero = await call('GET', '/notifications/unread-count', { token: tokens.student })
  check('the badge is empty afterwards', zero.body?.data?.unreadCount === 0,
    JSON.stringify(zero.body?.data))

  const stillEmpty = await call('GET', '/notifications?unreadOnly=true', { token: tokens.student })
  check('nothing unread is left to show', (stillEmpty.body?.data ?? []).length === 0,
    `got ${(stillEmpty.body?.data ?? []).length}`)
}

/* ------------------------------------------------------------------ */
/* Cross-user isolation (PRD 8.15)                                     */
/* ------------------------------------------------------------------ */

async function testScope(tokens) {
  console.log('\n[scope]')

  const mine = await call('GET', '/notifications?limit=100', { token: tokens.student })
  const others = await call('GET', '/notifications?limit=100', { token: tokens.otherStudent })
  const myIds = new Set((mine.body?.data ?? []).map((row) => row.id))
  const overlap = (others.body?.data ?? []).filter((row) => myIds.has(row.id))

  check('each inbox holds rows the other one does not',
    (others.body?.data ?? []).length === 0 || overlap.length === 0,
    JSON.stringify(overlap))

  // A guessed id from somebody else's inbox must read as "not found" —
  // the same answer as an id that never existed, so it leaks nothing.
  const foreign = (others.body?.data ?? [])[0] ?? null
  if (foreign) {
    const stolen = await call('PATCH', `/notifications/${foreign.id}/read`, { token: tokens.student })
    check('marking another user\'s notification read is a 404',
      stolen.status === 404, `${stolen.status} ${JSON.stringify(stolen.body)}`)
  } else {
    // Rahul's own rows can still prove the guard: hand the id to the other
    // student and expect the same 404.
    const mineRow = (mine.body?.data ?? [])[0]
    if (mineRow) {
      const stolen = await call('PATCH', `/notifications/${mineRow.id}/read`, { token: tokens.otherStudent })
      check('marking another user\'s notification read is a 404',
        stolen.status === 404, `${stolen.status} ${JSON.stringify(stolen.body)}`)
    } else {
      check('marking another user\'s notification read is 404 (no fixture)', false, 'no notifications')
    }
  }

  const bogus = await call('PATCH', '/notifications/000000000000000000000000/read', { token: tokens.student })
  check('an id that never existed is the same 404', bogus.status === 404, `${bogus.status}`)
}

/* ------------------------------------------------------------------ */
/* Reminder (PRD 8.15)                                                 */
/* ------------------------------------------------------------------ */

/**
 * Driven straight from the service rather than through HTTP: the sweep has
 * no endpoint, and the claim lives in the database where it belongs.
 *
 * NOTE: `sendUpcomingReminders` scans every SCHEDULED paper inside the
 * window, exactly as the deployed sweep does — which is the point.
 */
async function testReminder(hodId, groups) {
  console.log('\n[reminder]')

  const soon = await Exam.create({
    title: 'Phase 9 reminder fixture (due)',
    duration: 30,
    startTime: new Date(Date.now() + 10 * 60_000),
    endTime: new Date(Date.now() + 70 * 60_000),
    totalMarks: 4,
    passingMarks: 2,
    status: 'SCHEDULED',
    assignedGroups: [groups.rahul],
    createdBy: hodId,
  })
  createdExamIds.push(soon._id)

  const later = await Exam.create({
    title: 'Phase 9 reminder fixture (not due)',
    duration: 30,
    startTime: new Date(Date.now() + 60 * 60_000),
    endTime: new Date(Date.now() + 120 * 60_000),
    totalMarks: 4,
    passingMarks: 2,
    status: 'SCHEDULED',
    assignedGroups: [groups.rahul],
    createdBy: hodId,
  })
  createdExamIds.push(later._id)

  const first = await sendUpcomingReminders()
  check('the sweep reports work it did', first.due >= 1, JSON.stringify(first))
  check('the due paper was reminded', first.reminded >= 1, JSON.stringify(first))

  const dueAfter = await Exam.findById(soon._id)
  check('the reminder claim is stamped', dueAfter.reminderSentAt != null,
    String(dueAfter.reminderSentAt))

  const farAfter = await Exam.findById(later._id)
  check('a paper outside the window is left alone', farAfter.reminderSentAt == null,
    String(farAfter.reminderSentAt))

  const reminded = await Notification.find({ examId: soon._id, type: 'EXAM_REMINDER' })
  check('exactly one reminder row exists for the student', reminded.length === 1,
    `got ${reminded.length}`)
  check('the reminder says when it opens', /minute/.test(reminded[0]?.title ?? ''),
    String(reminded[0]?.title))

  // The second tick is the whole point of the claim: same window, no repeat.
  await sendUpcomingReminders()
  const afterSecond = await Notification.find({ examId: soon._id, type: 'EXAM_REMINDER' })
  check('a second tick does not remind again', afterSecond.length === 1,
    `got ${afterSecond.length}`)
}

/* ------------------------------------------------------------------ */
/* Results release (PRD 8.13 + 8.15)                                   */
/* ------------------------------------------------------------------ */

async function testResultsRelease(tokens, groups) {
  console.log('\n[results release]')

  // A finished paper with no attempts: every guard in publishResults passes
  // (nothing in progress, nothing unmarked) and the release still happens.
  // Assigned to both seeded groups so whichever student is watching, the
  // announcement lands in a real inbox.
  const { examId } = await buildExam(tokens.hod, {
    title: 'Phase 9 results release fixture',
    assignedGroups: [groups.rahul, groups.test1],
  })

  await call('POST', `/exams/${examId}/publish`, { token: tokens.hod })
  const completed = await call('POST', `/exams/${examId}/complete`, { token: tokens.hod })
  check('the fixture paper can be completed', completed.status === 200, `${completed.status}`)

  const released = await call('POST', `/exams/${examId}/results/publish`, { token: tokens.hod })
  check('the HOD can release results', released.status === 200,
    `${released.status} ${released.body?.message}`)

  const rows = await inboxFor(tokens.student, examId)
  check('the release is announced to the student', Boolean(typeOf(rows, 'RESULTS_PUBLISHED')),
    JSON.stringify(rows.map((row) => row.type)))

  const copy = typeOf(rows, 'RESULTS_PUBLISHED')
  check('the announcement points at the results', /results/i.test(copy?.title ?? ''),
    String(copy?.title))
}

/* ------------------------------------------------------------------ */

async function cleanup() {
  if (createdExamIds.length === 0) return

  const examIds = createdExamIds
    .filter(Boolean)
    .map((id) => (id instanceof mongoose.Types.ObjectId ? id : new mongoose.Types.ObjectId(id)))

  await Notification.deleteMany({ examId: { $in: examIds } })
  await mongoose.connection.db
    .collection(ExamQuestion.collection.name)
    .deleteMany({ examId: { $in: examIds } })
  await mongoose.connection.db.collection('exams').deleteMany({ _id: { $in: examIds } })

  if (createdQuestionIds.length === 0) return
  const questionIds = createdQuestionIds.map((id) => new mongoose.Types.ObjectId(id))
  await mongoose.connection.db.collection('questions').deleteMany({ _id: { $in: questionIds } })
}

async function main() {
  const hod = await login('hod@cse.edu', 'Hod@Exam2026')
  const student = await login('rahul@cse.edu', 'Student@2026')
  const other = await login('test1@cse.edu', 'TestPass@2026')

  const tokens = {
    hod: hod.token,
    student: student.token,
    otherStudent: other.token,
  }

  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15_000 })

  // The fan-out addresses students by semester + section, so the fixtures use
  // the seeded students' real groups rather than assuming one.
  const [rahulDoc, test1Doc] = await Promise.all([
    User.findOne({ email: 'rahul@cse.edu' }).lean(),
    User.findOne({ email: 'test1@cse.edu' }).lean(),
  ])
  if (!rahulDoc || !test1Doc) throw new Error('seeded students are missing — run the seed first')

  const groups = {
    rahul: { semester: rahulDoc.semester ?? 5, section: rahulDoc.section ?? 'A' },
    test1: { semester: test1Doc.semester ?? 5, section: test1Doc.section ?? 'B' },
  }

  try {
    await testFanOut(tokens, groups)
    await testInbox(tokens)
    await testScope(tokens)
    await testReminder(hod.user.id ?? idOf(hod.user), groups)
    await testResultsRelease(tokens, groups)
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
