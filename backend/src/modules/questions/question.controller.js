import { ok, created, paginated } from '../../shared/response.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { validated } from '../../middleware/validate.js'
import * as service from './question.service.js'

/** GET /questions/filters — distinct subjects and topics for the filter bar. */
export const filters = asyncHandler(async (_req, res) => {
  return ok(res, await service.filters(), 'Filters retrieved')
})

/** GET /questions */
export const list = asyncHandler(async (req, res) => {
  const result = await service.list(req.auth, validated(req, 'query'))
  return paginated(res, { ...result, message: 'Questions retrieved' })
})

/** GET /questions/:id */
export const get = asyncHandler(async (req, res) => {
  return ok(res, await service.get(req.params.id))
})

/** POST /questions */
export const create = asyncHandler(async (req, res) => {
  const question = await service.create(req.body, req.auth, req)
  return created(res, question, 'Question created')
})

/** PATCH /questions/:id */
export const update = asyncHandler(async (req, res) => {
  const question = await service.update(req.params.id, req.body, req.auth, req)
  return ok(res, question, 'Question updated')
})

/** DELETE /questions/:id */
export const remove = asyncHandler(async (req, res) => {
  const question = await service.remove(req.params.id, req.auth, req)
  return ok(res, question, 'Question deleted')
})

/** POST /questions/import — bulk JSON import with a per-item report. */
export const importBulk = asyncHandler(async (req, res) => {
  const report = await service.importMany(validated(req, 'body').questions, req.auth, req)
  return ok(res, report, `Imported ${report.created} of ${report.created + report.failed.length} questions`)
})

export default { filters, list, get, create, update, remove, importBulk }
