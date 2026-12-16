/**
 * Phase 4 API regression — question bank, image upload and paper management.
 *
 * Run with:  npm run test:phase4   (backend must be running on :5000)
 *
 * Pure Node (fetch + FormData), no test framework. Exits non-zero on any
 * failure so it is usable from CI later. Created questions are removed again
 * at the end, so the run is repeatable.
 */

import mongoose from 'mongoose'

// Loads and validates backend/.env, same as the server does.
import '../src/config/env.js'

const BASE = process.env.API_BASE ?? 'http://localhost:5000/api/v1'

/** Captured before the first request so audit assertions ignore stale rows. */
const runStartedAt = new Date()

let failures = 0
let passes = 0

/** Every question this run created, removed again during cleanup. */
const createdQuestions = []

function check(label, condition, detail = '') {
  if (condition) {
    passes += 1
    console.log(`  ok   ${label}`)
  } else {
    failures += 1
    console.log(`  FAIL ${label}${detail ? ` — ${detail}` : ''}`)
  }
}

async function call(method, path, { token, body, form } = {}) {
  const headers = {}
  if (token) headers.Authorization = `Bearer ${token}`

  let payload
  if (form) {
    payload = form
  } else if (body !== undefined) {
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

/* ------------------------------------------------------------------ */
/* Fixtures                                                            */
/* ------------------------------------------------------------------ */

/** A valid 1x1 PNG. */
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
)

function imageForm(bytes, type, filename = 'image.png') {
  const form = new FormData()
  form.append('image', new Blob([bytes], { type }), filename)
  return form
}

function questionPayload(overrides = {}) {
  return {
    questionText: 'What is the time complexity of binary search?',
    options: [
      { id: 'A', text: 'O(n)' },
      { id: 'B', text: 'O(log n)' },
      { id: 'C', text: 'O(n log n)' },
      { id: 'D', text: 'O(1)' },
    ],
    correctOptionId: 'B',
    marks: 4,
    negativeMarks: 0,
    difficulty: 'EASY',
    subject: 'Data Structures',
    topic: 'Searching',
    explanation: 'The search space halves each step.',
    ...overrides,
  }
}

async function createQuestion(token, overrides = {}) {
  const { status, body } = await call('POST', '/questions', { token, body: questionPayload(overrides) })
  if (status === 201) createdQuestions.push(body.data._id)
  return { status, body }
}

/* ------------------------------------------------------------------ */
/* Tests                                                               */
/* ------------------------------------------------------------------ */

async function testUploads(hodToken, studentToken) {
  console.log('\n[uploads]')

  const good = await call('POST', '/uploads/image', {
    token: hodToken,
    form: imageForm(PNG_BYTES, 'image/png'),
  })
  check('valid PNG uploads', good.status === 201 && good.body?.data?.publicId, `got ${good.status}`)
  const media = good.body?.data
  check(
    'publicId lives in the question folder',
    media?.publicId?.startsWith('cse-exam/questions/'),
    media?.publicId,
  )
  check('url is our Cloudinary CDN', media?.url?.startsWith('https://res.cloudinary.com/'), media?.url)

  const studentUpload = await call('POST', '/uploads/image', {
    token: studentToken,
    form: imageForm(PNG_BYTES, 'image/png'),
  })
  check('students cannot upload', studentUpload.status === 403, `got ${studentUpload.status}`)

  const fake = await call('POST', '/uploads/image', {
    token: hodToken,
    form: imageForm(Buffer.from('not an image at all'), 'image/png'),
  })
  check(
    'text bytes rejected by signature check',
    fake.status === 400 && fake.body?.code === 'INVALID_FILE_SIGNATURE',
    `${fake.status} ${fake.body?.code}`,
  )

  const mismatch = await call('POST', '/uploads/image', {
    token: hodToken,
    form: imageForm(PNG_BYTES, 'image/jpeg', 'photo.jpg'),
  })
  check(
    'declared type must match the bytes',
    mismatch.status === 400 && mismatch.body?.code === 'FILE_TYPE_MISMATCH',
    `${mismatch.status} ${mismatch.body?.code}`,
  )

  const big = await call('POST', '/uploads/image', {
    token: hodToken,
    form: imageForm(Buffer.alloc(6 * 1024 * 1024), 'image/png'),
  })
  check(
    'files over 5 MB rejected',
    big.status === 400 && big.body?.code === 'FILE_TOO_LARGE',
    `${big.status} ${big.body?.code}`,
  )

  const wrongFolder = await call('DELETE', '/uploads/image/some%2Fother%2Fasset', { token: hodToken })
  check(
    'delete refuses assets outside our folder',
    wrongFolder.status === 400 && wrongFolder.body?.code === 'INVALID_PUBLIC_ID',
    `${wrongFolder.status} ${wrongFolder.body?.code}`,
  )

  const removed = await call('DELETE', `/uploads/image/${encodeURIComponent(media.publicId)}`, {
    token: hodToken,
  })
  check('own asset deletes', removed.status === 200, `got ${removed.status}`)
}

async function testQuestionCrud(hodToken, facultyToken) {
  console.log('\n[questions]')

  const created = await createQuestion(hodToken)
  check('HOD creates a question', created.status === 201, `got ${created.status}`)
  const hodQuestion = created.body?.data

  const withBadRef = await createQuestion(hodToken, { questionMedia: { publicId: 'someone/else/asset' } })
  check('image reference outside our folder is refused', withBadRef.status === 400, `got ${withBadRef.status}`)

  const threeOptions = await createQuestion(hodToken, {
    options: [{ id: 'A', text: 'x' }, { id: 'B', text: 'y' }, { id: 'C', text: 'z' }],
  })
  check('three options rejected', threeOptions.status === 400, `got ${threeOptions.status}`)

  const emptyOption = await createQuestion(hodToken, {
    options: [
      { id: 'A', text: 'x' },
      { id: 'B', text: 'y' },
      { id: 'C', text: 'z' },
      { id: 'D', text: '' },
    ],
  })
  check('empty option rejected', emptyOption.status === 400, `got ${emptyOption.status}`)

  const badPenalty = await createQuestion(hodToken, { marks: 2, negativeMarks: 5 })
  check(
    'penalty above marks rejected with a field detail',
    badPenalty.status === 400 && badPenalty.body?.details?.some((d) => d.field === 'negativeMarks'),
    `${badPenalty.status} ${JSON.stringify(badPenalty.body?.details)}`,
  )

  const noSubject = await createQuestion(hodToken, { subject: '' })
  check('missing subject rejected', noSubject.status === 400, `got ${noSubject.status}`)

  const facultyCreated = await createQuestion(facultyToken, {
    questionText: 'Which sorting algorithm is stable?',
    subject: 'Data Structures',
    topic: 'Sorting',
    correctOptionId: 'A',
    options: [
      { id: 'A', text: 'Merge sort' },
      { id: 'B', text: 'Heap sort' },
      { id: 'C', text: 'Selection sort' },
      { id: 'D', text: 'Quick sort' },
    ],
  })
  check('faculty creates their own question', facultyCreated.status === 201, `got ${facultyCreated.status}`)
  const facultyQuestion = facultyCreated.body?.data

  const editOthers = await call('PATCH', `/questions/${hodQuestion._id}`, {
    token: facultyToken,
    body: { explanation: 'hijacked' },
  })
  check('faculty cannot edit another author question', editOthers.status === 403, `got ${editOthers.status}`)

  const hodEditsForeign = await call('PATCH', `/questions/${facultyQuestion._id}`, {
    token: hodToken,
    body: { explanation: 'tidied up by the HOD' },
  })
  check('HOD can edit any question', hodEditsForeign.status === 200, `got ${hodEditsForeign.status}`)

  const ownEdit = await call('PATCH', `/questions/${facultyQuestion._id}`, {
    token: facultyToken,
    body: { topic: 'Sorting' },
  })
  check('author edits own question', ownEdit.status === 200, `got ${ownEdit.status}`)

  const studentRead = await call('GET', '/questions')
  check('unauthenticated read is refused', studentRead.status === 401, `got ${studentRead.status}`)

  const filters = await call('GET', '/questions/filters', { token: hodToken })
  check(
    'filter metadata lists subjects',
    filters.status === 200 && filters.body?.data?.subjects?.includes('Data Structures'),
    JSON.stringify(filters.body?.data),
  )

  const scoped = await call('GET', '/questions?mine=true', { token: facultyToken })
  check(
    'mine=true returns only own questions',
    scoped.status === 200 && scoped.body?.data?.every((q) => q.createdBy === facultyQuestion.createdBy),
    `got ${scoped.status}`,
  )

  const searched = await call('GET', '/questions?q=binary search', { token: hodToken })
  check('free-text search finds the question', searched.body?.data?.length >= 1, `got ${searched.status}`)

  const filtered = await call('GET', '/questions?topic=Sorting', { token: hodToken })
  check(
    'topic filter narrows the list',
    filtered.body?.data?.length >= 1 && filtered.body.data.every((q) => q.topic === 'Sorting'),
    `got ${filtered.status}`,
  )

  const badPatch = await call('PATCH', `/questions/${hodQuestion._id}`, { token: hodToken, body: {} })
  check('empty patch rejected', badPatch.status === 400, `got ${badPatch.status}`)

  return { hodQuestion, facultyQuestion }
}

async function testImport(hodToken) {
  console.log('\n[import]')

  const report = await call('POST', '/questions/import', {
    token: hodToken,
    body: {
      questions: [
        questionPayload({ questionText: 'Imported: what is a stack?', topic: 'Stacks' }),
        questionPayload({ questionText: 'Imported: bad one', marks: 0 }),
        questionPayload({ questionText: 'Imported: another good one', topic: 'Queues' }),
      ],
    },
  })

  check('import returns a per-item report', report.status === 200, `got ${report.status}`)
  check('two rows imported', report.body?.data?.created === 2, JSON.stringify(report.body?.data))
  check(
    'the invalid row is reported, not silently dropped',
    report.body?.data?.failed?.length === 1 && report.body.data.failed[0].index === 1,
    JSON.stringify(report.body?.data?.failed),
  )

  const empty = await call('POST', '/questions/import', { token: hodToken, body: { questions: [] } })
  check('empty import rejected', empty.status === 400, `got ${empty.status}`)

  // Track the imported rows so cleanup can remove them.
  const listing = await call('GET', '/questions?q=Imported', { token: hodToken })
  for (const row of listing.body?.data ?? []) createdQuestions.push(row._id)
}

async function testPapers(hodToken, facultyAuth) {
  console.log('\n[paper]')

  const start = new Date(Date.now() + 3600_000)
  const end = new Date(Date.now() + 7200_000)

  const q1 = await createQuestion(hodToken, { marks: 50, topic: 'Paper A' })
  const q2 = await createQuestion(hodToken, { marks: 30, topic: 'Paper A' })
  check('paper fixtures created', q1.status === 201 && q2.status === 201, `${q1.status} ${q2.status}`)

  const examRes = await call('POST', '/exams', {
    token: hodToken,
    body: {
      title: 'Phase 4 paper fixture',
      duration: 60,
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      totalMarks: 100,
      passingMarks: 40,
      assignedGroups: [{ semester: 5, section: 'A' }],
    },
  })
  check('draft examination created', examRes.status === 201, `got ${examRes.status}`)
  const examId = examRes.body?.data?._id

  const emptyPublish = await call('POST', `/exams/${examId}/publish`, { token: hodToken })
  check(
    'publishing an empty paper is refused',
    emptyPublish.status === 400 && emptyPublish.body?.code === 'EMPTY_PAPER',
    `${emptyPublish.status} ${emptyPublish.body?.code}`,
  )

  const attach = await call('POST', `/exams/${examId}/questions`, {
    token: hodToken,
    body: { questionIds: [q1.body.data._id, q2.body.data._id] },
  })
  check(
    'questions attach to the paper',
    attach.status === 200 && attach.body?.data?.added === 2,
    `got ${attach.status}`,
  )
  check('paper rows are ordered', attach.body?.data?.items?.[0]?.displayOrder === 1)

  const reattach = await call('POST', `/exams/${examId}/questions`, {
    token: hodToken,
    body: { questionIds: [q1.body.data._id] },
  })
  check(
    'attaching the same question again is a no-op',
    reattach.body?.data?.added === 0,
    JSON.stringify(reattach.body?.data),
  )

  const studentAttach = await call('POST', `/exams/${examId}/questions`, {
    token: (await login('rahul@cse.edu', 'Student@2026')).token,
    body: { questionIds: [q1.body.data._id] },
  })
  check('students cannot edit a paper', studentAttach.status === 403, `got ${studentAttach.status}`)

  const publish = await call('POST', `/exams/${examId}/publish`, { token: hodToken })
  check(
    'publish succeeds once the paper exists',
    publish.status === 200,
    `${publish.status} ${publish.body?.message}`,
  )
  check(
    'total marks are taken from the paper (50 + 30 = 80)',
    publish.body?.data?.totalMarks === 80,
    `got ${publish.body?.data?.totalMarks}`,
  )
  check('publish stamps publishedAt', Boolean(publish.body?.data?.publishedAt))

  const frozenBefore = await call('GET', `/exams/${examId}/questions`, { token: hodToken })
  const snapshotBefore = frozenBefore.body?.data?.[0]?.questionSnapshot?.questionText

  const editAfterPublish = await call('PATCH', `/questions/${q1.body.data._id}`, {
    token: hodToken,
    body: { questionText: 'EDITED AFTER PUBLISH — must not appear in the paper' },
  })
  check('bank question can still be edited', editAfterPublish.status === 200, `got ${editAfterPublish.status}`)

  const frozenAfter = await call('GET', `/exams/${examId}/questions`, { token: hodToken })
  check(
    'published paper keeps its own snapshot',
    frozenAfter.body?.data?.[0]?.questionSnapshot?.questionText === snapshotBefore,
    `now: ${frozenAfter.body?.data?.[0]?.questionSnapshot?.questionText}`,
  )

  const lateEdit = await call('PATCH', `/exams/${examId}/questions/${q1.body.data._id}`, {
    token: hodToken,
    body: { marks: 10 },
  })
  check(
    'paper cannot be edited after publishing',
    lateEdit.status === 400 && lateEdit.body?.code === 'PAPER_NOT_EDITABLE',
    `${lateEdit.status} ${lateEdit.body?.code}`,
  )

  const deleteUsed = await call('DELETE', `/questions/${q1.body.data._id}`, { token: hodToken })
  check(
    'question on an open paper cannot be deleted',
    deleteUsed.status === 409 && deleteUsed.body?.code === 'QUESTION_IN_USE',
    `${deleteUsed.status} ${deleteUsed.body?.code}`,
  )

  // Draft-only paper editing, on a fresh draft.
  const draftRes = await call('POST', '/exams', {
    token: hodToken,
    body: {
      title: 'Phase 4 draft paper fixture',
      duration: 30,
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      totalMarks: 100,
      passingMarks: 10,
      assignedGroups: [{ semester: 5, section: 'B' }],
    },
  })
  const draftId = draftRes.body?.data?._id

  await call('POST', `/exams/${draftId}/questions`, {
    token: hodToken,
    body: { questionIds: [q1.body.data._id, q2.body.data._id] },
  })

  const rowPatch = await call('PATCH', `/exams/${draftId}/questions/${q2.body.data._id}`, {
    token: hodToken,
    body: { marks: 10, negativeMarks: 2 },
  })
  check('per-paper marks update on a draft', rowPatch.status === 200, `got ${rowPatch.status}`)

  const order = await call('PUT', `/exams/${draftId}/questions/order`, {
    token: hodToken,
    body: { questionIds: [q2.body.data._id, q1.body.data._id] },
  })
  check(
    'reorder applies the given sequence',
    order.status === 200 && order.body?.data?.[0]?.questionId === q2.body.data._id,
    JSON.stringify(order.body?.data?.map?.((row) => row.questionId)),
  )

  const badOrder = await call('PUT', `/exams/${draftId}/questions/order`, {
    token: hodToken,
    body: { questionIds: [q1.body.data._id] },
  })
  check(
    'reorder must list every question exactly once',
    badOrder.status === 400 && badOrder.body?.code === 'PAPER_REORDER_INVALID',
    `${badOrder.status} ${badOrder.body?.code}`,
  )

  const detach = await call('DELETE', `/exams/${draftId}/questions/${q1.body.data._id}`, {
    token: hodToken,
  })
  check(
    'question detaches from a draft',
    detach.status === 200 && detach.body?.data?.length === 1,
    `got ${detach.status}`,
  )

  const passTooHigh = await call('POST', '/exams', {
    token: hodToken,
    body: {
      title: 'Phase 4 pass mark fixture',
      duration: 30,
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      totalMarks: 100,
      passingMarks: 90,
      assignedGroups: [{ semester: 5, section: 'C' }],
    },
  })
  const passId = passTooHigh.body?.data?._id
  await call('POST', `/exams/${passId}/questions`, {
    token: hodToken,
    body: { questionIds: [q2.body.data._id] },
  })
  const passPublish = await call('POST', `/exams/${passId}/publish`, { token: hodToken })
  check(
    'pass mark above the paper total is refused',
    passPublish.status === 400 && passPublish.body?.code === 'PASSING_MARKS_EXCEED_PAPER',
    `${passPublish.status} ${passPublish.body?.code}`,
  )

  // Assigned faculty can read the paper of an exam they co-manage.
  const assignedExam = await call('POST', '/exams', {
    token: hodToken,
    body: {
      title: 'Phase 4 assigned fixture',
      duration: 30,
      startTime: start.toISOString(),
      endTime: end.toISOString(),
      totalMarks: 10,
      passingMarks: 5,
      assignedGroups: [{ semester: 5, section: 'D' }],
      facultyIds: [facultyAuth.userId],
    },
  })
  const assignedId = assignedExam.body?.data?._id
  await call('POST', `/exams/${assignedId}/questions`, {
    token: hodToken,
    body: { questionIds: [q2.body.data._id] },
  })
  const facultyRead = await call('GET', `/exams/${assignedId}/questions`, { token: facultyAuth.token })
  check(
    'assigned faculty can read their paper',
    facultyRead.status === 200,
    `got ${facultyRead.status} ${facultyRead.body?.message}`,
  )
  const unassignedRead = await call('GET', `/exams/${examId}/questions`, { token: facultyAuth.token })
  check(
    'unassigned faculty cannot read a paper',
    unassignedRead.status === 403,
    `got ${unassignedRead.status}`,
  )

  // Tidy up: cancel the fixtures so they do not linger as live records.
  for (const id of [examId, draftId, passId, assignedId]) {
    await call('POST', `/exams/${id}/cancel`, { token: hodToken })
  }
}

/* ------------------------------------------------------------------ */

async function cleanup(hodToken) {
  for (const id of createdQuestions) {
    await call('DELETE', `/questions/${id}`, { token: hodToken })
  }
}

/**
 * PRD 8.16 — every question-bank action must land in the audit log.
 * Filtered to this run so a previously recorded action cannot mask a
 * regression in the code path that should have written it.
 */
async function testAudit() {
  console.log('\n[audit]')

  const expected = [
    'QUESTION_CREATED',
    'QUESTION_MODIFIED',
    'QUESTION_DELETED',
    'QUESTION_IMPORTED',
    'QUESTION_PAPER_ATTACHED',
    'QUESTION_PAPER_MODIFIED',
    'QUESTION_PAPER_DETACHED',
    'QUESTION_PAPER_REORDERED',
  ]

  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15_000 })

    const rows = await mongoose.connection.db
      .collection('auditlogs')
      .aggregate([
        { $match: { action: { $regex: '^QUESTION_' }, createdAt: { $gte: runStartedAt } } },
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

async function main() {
  const hod = await login('hod@cse.edu', 'Hod@Exam2026')
  const faculty = await login('priya@cse.edu', 'Faculty@2026')
  const student = await login('rahul@cse.edu', 'Student@2026')

  await testUploads(hod.token, student.token)
  await testQuestionCrud(hod.token, faculty.token)
  await testImport(hod.token)
  await testPapers(hod.token, { token: faculty.token, userId: faculty.user.id })

  await cleanup(hod.token)
  await testAudit()

  console.log(`\n${passes} passed, ${failures} failed`)
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((error) => {
  console.error('\nTest run aborted:', error)
  process.exit(1)
})
