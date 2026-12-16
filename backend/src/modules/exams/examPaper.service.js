import { ExamQuestion } from './examPaper.model.js'
import { EXAM_STATUS } from './exam.model.js'
import { Question, buildQuestionSnapshot } from '../questions/question.model.js'
import { findOrFail, assertManageable } from './exam.service.js'
import { ApiError } from '../../utils/ApiError.js'
import { recordAudit } from '../audit/audit.service.js'

/**
 * Examination paper management (PRD 8.8).
 *
 * A paper can only be changed while its examination is a draft. Every row
 * carries its own copy of the question, so a published paper keeps rendering
 * even after the bank question is edited or deleted (PRD 8.8 — published
 * question snapshots).
 */

const PAPER_SORT = { displayOrder: 1 }

async function findExam(auth, examId) {
  const exam = await findOrFail(examId)
  assertManageable(exam, auth)
  return exam
}

function assertDraft(exam) {
  if (exam.status !== EXAM_STATUS.DRAFT) {
    throw ApiError.badRequest(
      `Only a draft examination's paper can be changed — this one is ${exam.status}`,
      'PAPER_NOT_EDITABLE',
      { status: exam.status },
    )
  }
}

async function paperOf(exam) {
  return ExamQuestion.find({ examId: exam._id }).sort(PAPER_SORT).lean()
}

/**
 * Renumbers the paper to a gap-free 1..n after a structural change, so
 * repeated attach/detach cycles cannot push displayOrder past its limit.
 */
async function compactOrder(exam) {
  const rows = await ExamQuestion.find({ examId: exam._id }).sort(PAPER_SORT).select('_id').lean()
  if (rows.length === 0) return

  await ExamQuestion.bulkWrite(
    rows.map((row, index) => ({
      updateOne: { filter: { _id: row._id }, update: { $set: { displayOrder: index + 1 } } },
    })),
  )
}

/* ------------------------------------------------------------------ */
/* Queries                                                             */
/* ------------------------------------------------------------------ */

export async function getPaper(auth, examId) {
  const exam = await findExam(auth, examId)
  return paperOf(exam)
}

/* ------------------------------------------------------------------ */
/* Mutations — DRAFT examinations only                                 */
/* ------------------------------------------------------------------ */

/**
 * Attaches bank questions. Idempotent: questions already on the paper are
 * skipped rather than rejected, so retrying a request is safe.
 */
export async function addQuestions(auth, examId, questionIds, req) {
  const exam = await findExam(auth, examId)
  assertDraft(exam)

  const ids = [...new Set(questionIds.map(String))]

  const questions = await Question.find({ _id: { $in: ids } })
  if (questions.length !== ids.length) {
    const found = new Set(questions.map((question) => String(question._id)))
    throw ApiError.badRequest('One or more of those questions no longer exist', 'QUESTION_NOT_FOUND', {
      missing: ids.filter((id) => !found.has(id)),
    })
  }

  const attached = await ExamQuestion.find({ examId: exam._id, questionId: { $in: ids } })
    .select('questionId')
    .lean()
  const alreadyPresent = new Set(attached.map((row) => String(row.questionId)))
  const fresh = questions.filter((question) => !alreadyPresent.has(String(question._id)))

  if (fresh.length === 0) return { added: 0, items: await paperOf(exam) }

  const placed = await ExamQuestion.countDocuments({ examId: exam._id })

  await ExamQuestion.insertMany(
    fresh.map((question, index) => ({
      examId: exam._id,
      questionId: question._id,
      displayOrder: placed + index + 1,
      marks: question.marks,
      negativeMarks: question.negativeMarks ?? 0,
      questionSnapshot: buildQuestionSnapshot(question),
      addedBy: auth.userId,
    })),
  )

  await compactOrder(exam)

  await recordAudit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'QUESTION_PAPER_ATTACHED',
    targetType: 'exam',
    targetId: exam._id,
    metadata: {
      added: fresh.length,
      titles: fresh.slice(0, 5).map((question) => question.questionText.slice(0, 80)),
    },
    req,
  })

  return { added: fresh.length, items: await paperOf(exam) }
}

/** Per-paper marks override (PRD 8.8 — marks per question). */
export async function updateRow(auth, examId, questionId, patch, req) {
  const exam = await findExam(auth, examId)
  assertDraft(exam)

  const row = await ExamQuestion.findOne({ examId: exam._id, questionId })
  if (!row) throw ApiError.notFound('That question is not on this paper')

  if (patch.marks !== undefined) row.marks = patch.marks
  if (patch.negativeMarks !== undefined) row.negativeMarks = patch.negativeMarks
  await row.save()

  await recordAudit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'QUESTION_PAPER_MODIFIED',
    targetType: 'exam',
    targetId: exam._id,
    metadata: { questionId: String(questionId), fields: Object.keys(patch) },
    req,
  })

  return row
}

export async function removeQuestion(auth, examId, questionId, req) {
  const exam = await findExam(auth, examId)
  assertDraft(exam)

  const row = await ExamQuestion.findOneAndDelete({ examId: exam._id, questionId })
  if (!row) throw ApiError.notFound('That question is not on this paper')

  await compactOrder(exam)

  await recordAudit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'QUESTION_PAPER_DETACHED',
    targetType: 'exam',
    targetId: exam._id,
    metadata: { questionId: String(questionId) },
    req,
  })

  return paperOf(exam)
}

/** Applies a full ordering, so drag-and-drop cannot leave the paper inconsistent. */
export async function reorder(auth, examId, questionIds, req) {
  const exam = await findExam(auth, examId)
  assertDraft(exam)

  const incoming = questionIds.map(String)
  const rows = await ExamQuestion.find({ examId: exam._id }).select('questionId').lean()
  const present = new Set(rows.map((row) => String(row.questionId)))

  const hasDuplicate = incoming.some((id, index) => incoming.indexOf(id) !== index)
  const isExactSet = incoming.length === present.size && incoming.every((id) => present.has(id))

  if (hasDuplicate || !isExactSet) {
    throw ApiError.badRequest(
      'Send every question on the paper exactly once, in the order you want',
      'PAPER_REORDER_INVALID',
    )
  }

  await ExamQuestion.bulkWrite(
    incoming.map((id, index) => ({
      updateOne: {
        filter: { examId: exam._id, questionId: id },
        update: { $set: { displayOrder: index + 1 } },
      },
    })),
  )

  await recordAudit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'QUESTION_PAPER_REORDERED',
    targetType: 'exam',
    targetId: exam._id,
    metadata: { count: incoming.length },
    req,
  })

  return paperOf(exam)
}

export default { getPaper, addQuestions, updateRow, removeQuestion, reorder }
