import { ok } from '../../shared/response.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { validated } from '../../middleware/validate.js'
import * as service from './monitoring.service.js'

/** GET /exams/:id/monitoring — the invigilator's room (PRD 8.11). */
export const monitoring = asyncHandler(async (req, res) => {
  const data = await service.getMonitoring(req.auth, req.params.id, validated(req, 'query'))
  ok(res, data)
})

/** GET /exams/:id/monitoring/summary — counts only, for cheap polling. */
export const summary = asyncHandler(async (req, res) => {
  ok(res, await service.getSummary(req.auth, req.params.id))
})

export default { monitoring, summary }
