import { ok, created, paginated } from '../../shared/response.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { validated } from '../../middleware/validate.js'
import * as service from './faculty.service.js'

/** GET /faculty */
export const list = asyncHandler(async (req, res) => {
  const result = await service.list(validated(req, 'query'))
  return paginated(res, { ...result, message: 'Faculty retrieved' })
})

/** GET /faculty/:id */
export const get = asyncHandler(async (req, res) => {
  const user = await service.get(req.params.id)
  return ok(res, user.toPublic())
})

/** POST /faculty */
export const create = asyncHandler(async (req, res) => {
  const user = await service.create(req.body, req.auth, req)
  return created(res, user.toPublic(), 'Faculty account created')
})

/** PATCH /faculty/:id */
export const update = asyncHandler(async (req, res) => {
  const user = await service.update(req.params.id, req.body, req.auth, req)
  return ok(res, user.toPublic(), 'Faculty account updated')
})

/** DELETE /faculty/:id — deactivates, never hard-deletes. */
export const remove = asyncHandler(async (req, res) => {
  const user = await service.remove(req.params.id, req.auth, req)
  return ok(res, user.toPublic(), 'Faculty account deactivated')
})

/** POST /faculty/:id/reset-password */
export const resetPassword = asyncHandler(async (req, res) => {
  const user = await service.resetPassword(req.params.id, req.body.password, req.auth, req)
  return ok(res, user.toPublic(), 'Password reset')
})
