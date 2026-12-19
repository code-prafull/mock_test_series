import { ok } from '../../shared/response.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import * as service from './dashboard.service.js'

/** GET /dashboard — department-wide counters for the overview page. */
export const overview = asyncHandler(async (req, res) => {
  const payload = await service.hodOverview()
  return ok(res, payload, 'Overview retrieved')
})

export default { overview }
