import { ok, created } from '../../shared/response.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { validated } from '../../middleware/validate.js'
import * as service from './department.service.js'

/** GET /departments */
export const list = asyncHandler(async (req, res) => {
  const items = await service.list(validated(req, 'query'))
  return ok(res, items, 'Departments retrieved')
})

/** GET /departments/:id */
export const get = asyncHandler(async (req, res) => {
  const dept = await service.get(req.params.id)
  return ok(res, dept)
})

/** POST /departments */
export const create = asyncHandler(async (req, res) => {
  const dept = await service.create(req.body, req.auth, req)
  return created(res, dept, 'Department created')
})

/** PATCH /departments/:id */
export const update = asyncHandler(async (req, res) => {
  const dept = await service.update(req.params.id, req.body, req.auth, req)
  return ok(res, dept, 'Department updated')
})

/** DELETE /departments/:id — deactivates. */
export const remove = asyncHandler(async (req, res) => {
  const dept = await service.remove(req.params.id, req.auth, req)
  return ok(res, dept, 'Department deactivated')
})
