import { Attempt, ATTEMPT_STATUS } from '../attempts/attempt.model.js'
import { User } from '../users/user.model.js'
import { ROLES } from '../users/roles.js'
import { assertManageable, findOrFail } from './exam.service.js'
import { onlineStudentIds } from '../../realtime/io.js'

/**
 * Live examination monitoring (PRD 8.11 / Phase 6).
 *
 * The dashboard answers three questions without a single aggregate query per
 * student: who is expected, who is writing right now, and who has finished.
 * Expected candidates come from the paper's assigned groups — the same rule
 * the attempt engine enforces — so a student whose profile does not match is
 * reported as NOT_STARTED rather than silently missing.
 *
 * Presence comes from the socket layer, not the database: it is who has the
 * paper open *now*, which no column can tell you.
 */

/** Rows sort busiest-first so the invigilator sees live papers at the top. */
const STATUS_ORDER = Object.freeze({
  [ATTEMPT_STATUS.IN_PROGRESS]: 0,
  [ATTEMPT_STATUS.SUBMITTED]: 1,
  [ATTEMPT_STATUS.EXPIRED]: 1,
  [ATTEMPT_STATUS.EVALUATION_PENDING]: 2,
  [ATTEMPT_STATUS.EVALUATED]: 2,
  NOT_STARTED: 3,
})

function buildSummary(rows, onlineCount) {
  const count = (status) => rows.filter((row) => row.status === status).length
  return {
    expected: rows.length,
    online: onlineCount,
    inProgress: count(ATTEMPT_STATUS.IN_PROGRESS),
    submitted: count(ATTEMPT_STATUS.SUBMITTED),
    expired: count(ATTEMPT_STATUS.EXPIRED),
    evaluated:
      count(ATTEMPT_STATUS.EVALUATED) + count(ATTEMPT_STATUS.EVALUATION_PENDING),
    notStarted: count('NOT_STARTED'),
  }
}

/** Everyone entitled to sit this paper, plus anyone who already has. */
async function expectedStudents(exam, attempts) {
  const query =
    exam.assignedGroups.length > 0
      ? {
          role: ROLES.STUDENT,
          isActive: true,
          $or: exam.assignedGroups.map((group) => ({
            semester: group.semester,
            section: group.section,
          })),
        }
      : { role: ROLES.STUDENT, isActive: true, _id: { $in: [] } }

  const [assigned, sitters] = await Promise.all([
    User.find(query)
      .select('name email rollNumber semester section')
      .lean(),
    // A candidate who sat the paper before a group was reassigned still has
    // an attempt — dropping them would hide a finished submission.
    attempts.length > 0
      ? User.find({ _id: { $in: attempts.map((row) => row.studentId) } })
          .select('name email rollNumber semester section')
          .lean()
      : Promise.resolve([]),
  ])

  const byId = new Map()
  for (const student of [...assigned, ...sitters]) byId.set(student._id.toString(), student)
  return [...byId.values()]
}

async function loadRows(exam) {
  const attempts = await Attempt.find({ examId: exam._id })
    .select(
      'studentId status startedAt expiresAt submittedAt lastActivityAt answeredCount obtainedMarks submissionReason tabSwitches',
    )
    .lean()

  const students = await expectedStudents(exam, attempts)
  const attemptByStudent = new Map(attempts.map((row) => [row.studentId.toString(), row]))
  const online = new Set(onlineStudentIds(exam._id))
  const now = Date.now()

  const rows = students.map((student) => {
    const key = student._id.toString()
    const attempt = attemptByStudent.get(key) ?? null
    const isLive = attempt?.status === ATTEMPT_STATUS.IN_PROGRESS

    return {
      studentId: key,
      name: student.name,
      rollNumber: student.rollNumber ?? null,
      semester: student.semester ?? null,
      section: student.section ?? null,
      status: attempt?.status ?? 'NOT_STARTED',
      online: online.has(key),
      startedAt: attempt?.startedAt ?? null,
      submittedAt: attempt?.submittedAt ?? null,
      expiresAt: attempt?.expiresAt ?? null,
      /** Seconds left on the server clock — the only clock that counts. */
      remainingSeconds: isLive ? Math.max(0, Math.round((attempt.expiresAt - now) / 1000)) : null,
      lastActivityAt: attempt?.lastActivityAt ?? null,
      answeredCount: attempt?.answeredCount ?? 0,
      obtainedMarks: attempt?.obtainedMarks ?? null,
      submissionReason: attempt?.submissionReason ?? null,
      /** Proctoring flag — how often this candidate left the paper. */
      tabSwitches: attempt?.tabSwitches ?? 0,
    }
  })

  rows.sort((left, right) => {
    const byStatus = (STATUS_ORDER[left.status] ?? 9) - (STATUS_ORDER[right.status] ?? 9)
    if (byStatus !== 0) return byStatus
    // Within a band, the quietest candidate sorts last so a student who has
    // stopped touching the paper stands out at the top.
    const l = left.lastActivityAt ? new Date(left.lastActivityAt).getTime() : 0
    const r = right.lastActivityAt ? new Date(right.lastActivityAt).getTime() : 0
    return r - l
  })

  return { rows, onlineCount: online.size }
}

function applyFilters(rows, query) {
  let filtered = rows
  if (query.status) filtered = filtered.filter((row) => row.status === query.status)
  if (query.online != null) filtered = filtered.filter((row) => row.online === query.online)
  if (query.q) {
    const needle = String(query.q).trim().toLowerCase()
    filtered = filtered.filter(
      (row) =>
        row.name?.toLowerCase().includes(needle) ||
        row.rollNumber?.toLowerCase().includes(needle),
    )
  }
  return filtered
}

/** PRD 8.11 — the whole room: every expected candidate and where they are. */
export async function getMonitoring(auth, examId, query = {}) {
  const exam = await findOrFail(examId)
  assertManageable(exam, auth)

  const { rows, onlineCount } = await loadRows(exam)
  const filtered = applyFilters(rows, query)

  return {
    exam: {
      id: exam._id.toString(),
      title: exam.title,
      status: exam.status,
      duration: exam.duration,
      startTime: exam.startTime,
      endTime: exam.endTime,
      assignedGroups: exam.assignedGroups,
    },
    summary: buildSummary(rows, onlineCount),
    students: filtered,
    generatedAt: new Date().toISOString(),
  }
}

/** Cheap polling companion — counts only, for the header strip. */
export async function getSummary(auth, examId) {
  const exam = await findOrFail(examId)
  assertManageable(exam, auth)

  const { rows, onlineCount } = await loadRows(exam)
  return {
    examId: exam._id.toString(),
    status: exam.status,
    summary: buildSummary(rows, onlineCount),
    generatedAt: new Date().toISOString(),
  }
}
