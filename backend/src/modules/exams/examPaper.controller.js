import { ok } from '../../shared/response.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { validated } from '../../middleware/validate.js'
import * as service from './examPaper.service.js'

/** GET /exams/:examId/questions — the ordered paper. */
export const list = asyncHandler(async (req, res) => {
  const items = await service.getPaper(req.auth, req.params.examId)
  return ok(res, items, 'Question paper retrieved')
})

/** POST /exams/:examId/questions — attach bank questions. */
export const attach = asyncHandler(async (req, res) => {
  const result = await service.addQuestions(
    req.auth,
    req.params.examId,
    validated(req, 'body').questionIds,
    req,
  )
  return ok(
    res,
    result,
    result.added > 0 ? `${result.added} question(s) added` : 'Those questions are already on this paper',
  )
})

/** PATCH /exams/:examId/questions/:questionId — per-paper marks. */
export const updateRow = asyncHandler(async (req, res) => {
  const row = await service.updateRow(
    req.auth,
    req.params.examId,
    req.params.questionId,
    validated(req, 'body'),
    req,
  )
  return ok(res, row, 'Paper question updated')
})

/** DELETE /exams/:examId/questions/:questionId */
export const detach = asyncHandler(async (req, res) => {
  const items = await service.removeQuestion(req.auth, req.params.examId, req.params.questionId, req)
  return ok(res, items, 'Question removed from the paper')
})

/** PUT /exams/:examId/questions/order */
export const reorder = asyncHandler(async (req, res) => {
  const items = await service.reorder(
    req.auth,
    req.params.examId,
    validated(req, 'body').questionIds,
    req,
  )
  return ok(res, items, 'Paper reordered')
})

export default { list, attach, updateRow, detach, reorder }
