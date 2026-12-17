import { ok } from '../../shared/response.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { validated } from '../../middleware/validate.js'
import * as service from './audit.service.js'

/** GET /audit — HOD only (PRD 8.16). */
export const list = asyncHandler(async (req, res) => {
  const query = validated(req, 'query')
  const result = await service.list({
    page: query.page ?? 1,
    limit: query.limit ?? 25,
    action: query.action ?? null,
    targetType: query.targetType ?? null,
    from: query.from ?? null,
    to: query.to ?? null,
    q: query.q ?? null,
  })

  return res.status(200).json({
    success: true,
    message: 'Audit log retrieved',
    data: result.items,
    pagination: result.pagination,
  })
})

/** GET /audit/actions — the filter menu, derived from what the log holds. */
export const actions = asyncHandler(async (_req, res) => {
  const known = await service.knownActions()
  return ok(res, { actions: known }, 'Known actions retrieved')
})
