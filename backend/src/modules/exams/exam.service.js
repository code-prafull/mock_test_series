import { Exam, EXAM_STATUS, EXAM_TRANSITIONS } from './exam.model.js'
import { ExamQuestion } from './examPaper.model.js'
import { ROLES } from '../users/roles.js'
import { ApiError } from '../../utils/ApiError.js'
import { escapeRegex, parsePagination } from '../../utils/pagination.js'
import { recordAudit } from '../audit/audit.service.js'

/** Examination management (PRD 8.6). */

const SORT = { createdAt: -1 }

/** HOD sees everything; faculty only see exams they own or co-manage. */
function scopeFilter(role, userId) {
  if (role === ROLES.HOD) return {}
  return { $or: [{ createdBy: userId }, { facultyIds: userId }] }
}

function assertVisible(exam, auth) {
  if (auth.role === ROLES.HOD) return
  const owns = String(exam.createdBy) === auth.userId
  const assigned = exam.facultyIds.some((id) => String(id) === auth.userId)
  if (!owns && !assigned) throw ApiError.forbidden('This examination is not assigned to you')
}

/** Management rights: HOD always, plus the creator and assigned faculty. */
export function assertManageable(exam, auth) {
  assertVisible(exam, auth)
}

export async function findOrFail(id) {
  if (!/^[0-9a-fA-F]{24}$/.test(id)) throw ApiError.notFound('Examination not found')
  const exam = await Exam.findById(id)
  if (!exam) throw ApiError.notFound('Examination not found')
  return exam
}

/* ------------------------------------------------------------------ */
/* Queries                                                             */
/* ------------------------------------------------------------------ */

export async function list(auth, query = {}) {
  const { page, limit, skip } = parsePagination(query)
  const filter = scopeFilter(auth.role, auth.userId)

  if (query.status) filter.status = query.status
  if (query.semester) filter['assignedGroups.semester'] = query.semester
  if (query.q) filter.title = new RegExp(escapeRegex(query.q), 'i')

  const [items, total] = await Promise.all([
    Exam.find(filter).sort(SORT).skip(skip).limit(limit).lean(),
    Exam.countDocuments(filter),
  ])

  return { items, total, page, limit }
}

export async function get(auth, id) {
  const exam = await findOrFail(id)
  assertVisible(exam, auth)
  return exam
}

/* ------------------------------------------------------------------ */
/* Create / update                                                     */
/* ------------------------------------------------------------------ */

export async function create(payload, auth, req) {
  const exam = await Exam.create({
    ...payload,
    // A creator always manages their own exam.
    facultyIds: [...new Set([...(payload.facultyIds ?? []), auth.userId])],
    createdBy: auth.userId,
    status: EXAM_STATUS.DRAFT,
  })

  await recordAudit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'EXAM_CREATED',
    targetType: 'exam',
    targetId: exam._id,
    metadata: { title: exam.title, groups: exam.assignedGroups },
    req,
  })

  return exam
}

/**
 * Editing is restricted to DRAFT (PRD 8.6 — a published paper must not be
 * silently modified). Schedule changes after publishing go through the
 * lifecycle endpoints instead.
 */
export async function update(id, patch, auth, req) {
  const exam = await findOrFail(id)
  assertManageable(exam, auth)

  if (exam.status !== EXAM_STATUS.DRAFT) {
    throw ApiError.badRequest(
      `A ${exam.status} examination cannot be edited. Create a new draft instead.`,
      'EXAM_NOT_EDITABLE',
    )
  }

  // Keep the creator in the management list.
  if (patch.facultyIds) {
    patch.facultyIds = [...new Set([...patch.facultyIds, String(exam.createdBy)])]
  }

  Object.assign(exam, patch)

  try {
    await exam.save()
  } catch (error) {
    if (error?.name === 'ValidationError') {
      const details = Object.values(error.errors).map((e) => ({ field: e.path, message: e.message }))
      throw ApiError.badRequest('Validation failed', 'VALIDATION_ERROR', details)
    }
    throw error
  }

  await recordAudit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'EXAM_MODIFIED',
    targetType: 'exam',
    targetId: exam._id,
    metadata: { fields: Object.keys(patch) },
    req,
  })

  return exam
}

/* ------------------------------------------------------------------ */
/* Lifecycle (PRD 8.6 — Exam actions)                                  */
/* ------------------------------------------------------------------ */

const LIFECYCLE = {
  publish: { from: EXAM_STATUS.DRAFT, to: EXAM_STATUS.SCHEDULED, action: 'EXAM_PUBLISHED' },
  start: { from: EXAM_STATUS.SCHEDULED, to: EXAM_STATUS.LIVE, action: 'EXAM_STARTED' },
  pause: { from: EXAM_STATUS.LIVE, to: EXAM_STATUS.PAUSED, action: 'EXAM_PAUSED' },
  resume: { from: EXAM_STATUS.PAUSED, to: EXAM_STATUS.LIVE, action: 'EXAM_RESUMED' },
  complete: { from: [EXAM_STATUS.LIVE, EXAM_STATUS.PAUSED, EXAM_STATUS.SCHEDULED], to: EXAM_STATUS.COMPLETED, action: 'EXAM_COMPLETED' },
  cancel: { from: [EXAM_STATUS.DRAFT, EXAM_STATUS.SCHEDULED, EXAM_STATUS.LIVE, EXAM_STATUS.PAUSED], to: EXAM_STATUS.CANCELLED, action: 'EXAM_CANCELLED' },
  terminate: { from: [EXAM_STATUS.LIVE, EXAM_STATUS.PAUSED], to: EXAM_STATUS.COMPLETED, action: 'EXAM_TERMINATED' },
}

function allows(current, next) {
  return (EXAM_TRANSITIONS[current] ?? []).includes(next)
}

/**
 * Resolves what the examination is worth before it is published.
 *
 * PRD 8.8 lists "Total marks" as paper configuration, so the paper is the
 * source of truth: `totalMarks` is taken from the sum of its question marks
 * instead of the value typed into the form, which keeps the percentage that
 * Phase 7 evaluates against correct by construction.
 *
 * Publishing is refused when there is nothing to sit, when the paper is
 * worth nothing, or when the configured pass mark no longer fits.
 */
async function resolvePublishMarks(exam) {
  const rows = await ExamQuestion.find({ examId: exam._id }).select('marks').lean()

  if (rows.length === 0) {
    throw ApiError.badRequest('Add at least one question before publishing this examination', 'EMPTY_PAPER')
  }

  const paperTotal = rows.reduce((sum, row) => sum + row.marks, 0)

  if (paperTotal < 1) {
    throw ApiError.badRequest('The paper must be worth at least 1 mark', 'EMPTY_PAPER', { paperTotal })
  }

  if (exam.passingMarks > paperTotal) {
    throw ApiError.badRequest(
      `Passing marks (${exam.passingMarks}) exceed the paper total (${paperTotal}). Lower the pass mark or attach more questions.`,
      'PASSING_MARKS_EXCEED_PAPER',
      { passingMarks: exam.passingMarks, paperTotal },
    )
  }

  return { totalMarks: paperTotal, questionCount: rows.length }
}

/**
 * Runs a lifecycle transition atomically: the status is only changed if it
 * is still in the expected state, so two concurrent "start" requests cannot
 * both succeed.
 */
export async function transition(id, verb, auth, req, metadata = {}) {
  const spec = LIFECYCLE[verb]
  if (!spec) throw ApiError.badRequest(`Unknown action "${verb}"`)

  const exam = await findOrFail(id)
  assertManageable(exam, auth)

  // Terminate/cancel are destructive — HOD only (PRD 4.1).
  if ((verb === 'terminate' || verb === 'cancel') && auth.role !== ROLES.HOD) {
    throw ApiError.forbidden('Only the HOD can cancel or terminate an examination')
  }

  if (!Array.isArray(spec.from) ? exam.status !== spec.from : !spec.from.includes(exam.status)) {
    throw ApiError.badRequest(
      `Cannot ${verb} an examination that is ${exam.status}`,
      'INVALID_STATUS_TRANSITION',
      { current: exam.status, expected: spec.from },
    )
  }

  if (!allows(exam.status, spec.to)) {
    throw ApiError.badRequest('That transition is not allowed', 'INVALID_STATUS_TRANSITION')
  }

  // Checked after the status guard so the error names the real problem.
  const publishMeta = verb === 'publish' ? await resolvePublishMarks(exam) : {}

  const setFields = { status: spec.to }
  if (verb === 'publish') {
    setFields.publishedAt = new Date()
    setFields.totalMarks = publishMeta.totalMarks
  }

  const updated = await Exam.findOneAndUpdate(
    { _id: exam._id, status: exam.status },
    { $set: setFields, $inc: { revision: 1 } },
    { new: true },
  )

  if (!updated) {
    // Someone else moved it between our read and write.
    throw ApiError.conflict('The examination status changed. Refresh and try again.', 'RACE_CONDITION')
  }

  await recordAudit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: spec.action,
    targetType: 'exam',
    targetId: updated._id,
    metadata: { title: updated.title, from: exam.status, to: spec.to, ...publishMeta, ...metadata },
    req,
  })

  return updated
}

export default { list, get, create, update, transition }
