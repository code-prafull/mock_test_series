import { ok, created, paginated } from '../../shared/response.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { validated } from '../../middleware/validate.js'
import * as service from './students.service.js'

/** GET /students */
export const list = asyncHandler(async (req, res) => {
  const result = await service.list(validated(req, 'query'))
  return paginated(res, { ...result, message: 'Students retrieved' })
})

/** GET /students/:id */
export const get = asyncHandler(async (req, res) => {
  const user = await service.get(req.params.id)
  return ok(res, user.toPublic())
})

/** POST /students */
export const create = asyncHandler(async (req, res) => {
  const user = await service.create(req.body, req.auth, req)
  return created(res, user.toPublic(), 'Student account created')
})

/** PATCH /students/:id */
export const update = asyncHandler(async (req, res) => {
  const user = await service.update(req.params.id, req.body, req.auth, req)
  return ok(res, user.toPublic(), 'Student account updated')
})

/** DELETE /students/:id — deactivates, never hard-deletes. */
export const remove = asyncHandler(async (req, res) => {
  const user = await service.remove(req.params.id, req.auth, req)
  return ok(res, user.toPublic(), 'Student account deactivated')
})

/** POST /students/:id/reset-password */
export const resetPassword = asyncHandler(async (req, res) => {
  const user = await service.resetPassword(req.params.id, req.body.password, req.auth, req)
  return ok(res, user.toPublic(), 'Password reset')
})
