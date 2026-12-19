import { Question, DIFFICULTIES, buildQuestionSnapshot } from './question.model.js'
import { createQuestionSchema } from './question.validator.js'
import { Exam, EXAM_STATUS } from '../exams/exam.model.js'
import { ExamQuestion } from '../exams/examPaper.model.js'
import { ROLES } from '../users/roles.js'
import { ApiError } from '../../utils/ApiError.js'
import { escapeRegex, parsePagination } from '../../utils/pagination.js'
import { recordAudit } from '../audit/audit.service.js'
import { toMedia } from '../uploads/upload.service.js'

/**
 * Reusable question bank (PRD 8.7).
 *
 * Read access is shared — a department bank is only useful if faculty can
 * reuse each other's questions. Write access is not: only the HOD or the
 * author may change a question.
 *
 * Students never reach this service. The answer key lives here, so exposing
 * it would break PRD 12 ("never expose correct options to student clients").
 */

const SORT = { createdAt: -1 }

/** Papers in these states keep tracking the bank when a question changes. */
const SNAPSHOT_LIVE_STATUSES = [EXAM_STATUS.DRAFT]

/** Papers in these states block deleting a question they still reference. */
const BLOCKING_EXAM_STATUSES = [
  EXAM_STATUS.DRAFT,
  EXAM_STATUS.SCHEDULED,
  EXAM_STATUS.LIVE,
  EXAM_STATUS.PAUSED,
]

function assertManageable(question, auth) {
  if (auth.role === ROLES.HOD) return
  if (String(question.createdBy) !== auth.userId) {
    throw ApiError.forbidden('Only the HOD or the author can change this question')
  }
}

async function findOrFail(id) {
  if (!/^[0-9a-fA-F]{24}$/.test(id)) throw ApiError.notFound('Question not found')
  const question = await Question.findById(id)
  if (!question) throw ApiError.notFound('Question not found')
  return question
}

/* ------------------------------------------------------------------ */
/* Payload shaping                                                     */
/* ------------------------------------------------------------------ */

/**
 * Turns the validated payload into stored fields.
 * Media is rebuilt from its public id so the URL is always the one our
 * Cloudinary account serves, never a link supplied by the client.
 */
function buildFields(payload) {
  const fields = { ...payload }

  if ('questionMedia' in fields) {
    fields.questionMedia = fields.questionMedia ? toMedia(fields.questionMedia) : null
  }

  if (fields.options) {
    fields.options = fields.options.map((option) => ({
      id: option.id,
      text: option.text ?? '',
      media: option.media ? toMedia(option.media) : null,
    }))
  }

  return fields
}

/**
 * Cross-field rules that need the stored record when the request only
 * supplies half of a pair (PRD 8.7 — negative marks).
 *
 * Option membership and "every option has content" are already guaranteed by
 * the Zod schema (exactly four distinct A-D options) and by the Mongoose
 * enums, so repeating them here would only add unreachable branches.
 */
function assertConsistent(fields, current = null) {
  const marks = fields.marks ?? current?.marks
  const penalty = fields.negativeMarks ?? current?.negativeMarks ?? 0

  if (marks !== undefined && penalty > marks) {
    throw ApiError.badRequest('Validation failed', 'VALIDATION_ERROR', [
      { field: 'negativeMarks', message: 'The penalty cannot exceed the marks awarded' },
    ])
  }
}

/**
 * Keeps paper copies of this question in step while the owning examination
 * is still a draft. Once an examination is published it stops appearing
 * here, which is what freezes the published paper (PRD 8.8).
 */
async function refreshDraftSnapshots(question) {
  const draftExamIds = await Exam.distinct('_id', { status: { $in: SNAPSHOT_LIVE_STATUSES } })
  if (draftExamIds.length === 0) return

  await ExamQuestion.updateMany(
    { questionId: question._id, examId: { $in: draftExamIds } },
    { $set: { questionSnapshot: buildQuestionSnapshot(question) } },
  )
}

/* ------------------------------------------------------------------ */
/* Queries                                                             */
/* ------------------------------------------------------------------ */

export async function list(auth, query) {
  const { page, limit, skip } = parsePagination(query)
  const filter = {}

  if (query.q) {
    const pattern = new RegExp(escapeRegex(query.q), 'i')
    filter.$or = [{ questionText: pattern }, { subject: pattern }, { topic: pattern }]
  }
  if (query.subject) filter.subject = query.subject
  if (query.topic) filter.topic = query.topic
  if (query.difficulty) filter.difficulty = query.difficulty
  if (query.mine === 'true') filter.createdBy = auth.userId

  const [items, total] = await Promise.all([
    Question.find(filter).sort(SORT).skip(skip).limit(limit).lean(),
    Question.countDocuments(filter),
  ])

  return { items, total, page, limit }
}

export async function get(id) {
  return findOrFail(id)
}

/** Distinct subjects and topics, for populating the filter controls. */
export async function filters() {
  const [subjects, topics] = await Promise.all([Question.distinct('subject'), Question.distinct('topic')])

  return {
    subjects: subjects.filter(Boolean).sort((a, b) => a.localeCompare(b)),
    topics: topics.filter(Boolean).sort((a, b) => a.localeCompare(b)),
    difficulties: [...DIFFICULTIES],
  }
}

/* ------------------------------------------------------------------ */
/* Create / update / delete                                            */
/* ------------------------------------------------------------------ */

async function insertOne(payload, auth) {
  const fields = buildFields(payload)
  assertConsistent(fields)
  return Question.create({ ...fields, createdBy: auth.userId })
}

export async function create(payload, auth, req) {
  const question = await insertOne(payload, auth)

  await recordAudit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'QUESTION_CREATED',
    targetType: 'question',
    targetId: question._id,
    metadata: {
      subject: question.subject,
      topic: question.topic,
      difficulty: question.difficulty,
      marks: question.marks,
    },
    req,
  })

  return question
}

export async function update(id, patch, auth, req) {
  const question = await findOrFail(id)
  assertManageable(question, auth)

  const fields = buildFields(patch)
  assertConsistent(fields, question)

  Object.assign(question, fields)
  // Mongoose ValidationError is rendered centrally by the error handler.
  await question.save()

  await refreshDraftSnapshots(question)

  await recordAudit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'QUESTION_MODIFIED',
    targetType: 'question',
    targetId: question._id,
    metadata: { fields: Object.keys(fields) },
    req,
  })

  return question
}

/**
 * Deleting a question that an open examination still references would leave
 * that paper pointing at nothing, so it is refused with the exam titles.
 *
 * Images are deliberately left in Cloudinary: finished papers keep their own
 * snapshot and must keep rendering. PRD 6.6 image deletion is an explicit
 * action through DELETE /uploads/image/:publicId instead.
 */
export async function remove(id, auth, req) {
  const question = await findOrFail(id)
  assertManageable(question, auth)

  const rows = await ExamQuestion.find({ questionId: question._id }).select('examId').lean()

  if (rows.length > 0) {
    const examIds = [...new Set(rows.map((row) => String(row.examId)))]
    const blocking = await Exam.find({ _id: { $in: examIds }, status: { $in: BLOCKING_EXAM_STATUSES } })
      .select('title status')
      .lean()

    if (blocking.length > 0) {
      throw ApiError.conflict(
        `This question is on the paper of ${blocking.length} open examination(s): ${blocking
          .map((exam) => exam.title)
          .join(', ')}. Remove it from the paper first.`,
        'QUESTION_IN_USE',
        { exams: blocking.map((exam) => ({ id: exam._id, title: exam.title, status: exam.status })) },
      )
    }

    await ExamQuestion.deleteMany({ questionId: question._id })
  }

  await question.deleteOne()

  await recordAudit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'QUESTION_DELETED',
    targetType: 'question',
    targetId: question._id,
    metadata: { subject: question.subject, topic: question.topic, text: question.questionText.slice(0, 120) },
    req,
  })

  return question
}

/**
 * Bulk JSON import (PRD 8.7). Each item is validated and saved on its own so
 * one malformed row cannot discard the rest of the batch.
 */
export async function importMany(items, auth, req) {
  const created = []
  const failed = []

  for (const [index, item] of items.entries()) {
    // Validate per row so one malformed question cannot discard the batch.
    const parsed = createQuestionSchema.safeParse(item)
    if (!parsed.success) {
      failed.push({
        index,
        message: 'Validation failed',
        details: parsed.error.issues.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      })
      continue
    }

    try {
      const question = await insertOne(parsed.data, auth)
      created.push(String(question._id))
    } catch (error) {
      failed.push({
        index,
        message: error?.message ?? 'Could not save this question',
        details: error?.details ?? null,
      })
    }
  }

  await recordAudit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'QUESTION_IMPORTED',
    targetType: 'question_bank',
    metadata: { requested: items.length, created: created.length, failed: failed.length },
    req,
  })

  // `ids` lets a caller (the paper builder) attach what it just imported
  // without a second round-trip through the bank.
  return { created: created.length, ids: created, failed }
}

export default { list, get, filters, create, update, remove, importMany }
