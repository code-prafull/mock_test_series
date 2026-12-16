import { ok, created, paginated } from '../../shared/response.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { validated } from '../../middleware/validate.js'
import * as service from './exam.service.js'

/** GET /exams */
export const list = asyncHandler(async (req, res) => {
  const result = await service.list(req.auth, validated(req, 'query'))
  return paginated(res, { ...result, message: 'Examinations retrieved' })
})

/** GET /exams/:id */
export const get = asyncHandler(async (req, res) => {
  const exam = await service.get(req.auth, req.params.id)
  return ok(res, exam)
})

/** POST /exams */
export const create = asyncHandler(async (req, res) => {
  const exam = await service.create(req.body, req.auth, req)
  return created(res, exam, 'Examination created')
})

/** PATCH /exams/:id — DRAFT only. */
export const update = asyncHandler(async (req, res) => {
  const exam = await service.update(req.params.id, req.body, req.auth, req)
  return ok(res, exam, 'Examination updated')
})

/* ---------------- Lifecycle actions (PRD 8.6) ---------------- */

const run = (verb, extraMeta) =>
  asyncHandler(async (req, res) => {
    const exam = await service.transition(req.params.id, verb, req.auth, req, {
      ...(extraMeta ? extraMeta(req) : {}),
    })
    return ok(res, exam, `${verb} executed`)
  })

export const publish = run('publish')
export const start = run('start')
export const pause = run('pause')
export const resume = run('resume')
export const complete = run('complete')
export const cancel = run('cancel')

/** POST /exams/:id/terminate — HOD only, requires a reason for the audit log. */
export const terminate = asyncHandler(async (req, res) => {
  const exam = await service.transition(req.params.id, 'terminate', req.auth, req, {
    reason: req.body.reason,
  })
  return ok(res, exam, 'Examination terminated')
})

export default { list, get, create, update, publish, start, pause, resume, complete, cancel, terminate }
