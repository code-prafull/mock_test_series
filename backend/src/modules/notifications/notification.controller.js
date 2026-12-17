import { ok } from '../../shared/response.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { validated } from '../../middleware/validate.js'
import * as service from './notification.service.js'

/**
 * Notifications are always the caller's own (PRD 8.15): every handler passes
 * `req.auth.userId` into the service, and the service puts it in the filter.
 * There is no id a student can use to read someone else's inbox.
 */

/** GET /notifications */
export const list = asyncHandler(async (req, res) => {
  const query = validated(req, 'query')
  const result = await service.list(req.auth.userId, {
    page: query.page ?? 1,
    limit: query.limit ?? 20,
    unreadOnly: query.unreadOnly === 'true',
  })

  // Same envelope as `paginated()` plus the badge count, so a single fetch
  // can paint both the list and the bell.
  return res.status(200).json({
    success: true,
    message: 'Notifications retrieved',
    data: result.items,
    pagination: result.pagination,
    unreadCount: result.unreadCount,
  })
})

/** GET /notifications/unread-count — the header badge, no document fetch. */
export const unreadCount = asyncHandler(async (req, res) => {
  const count = await service.unreadCount(req.auth.userId)
  return ok(res, { unreadCount: count }, 'Unread count retrieved')
})

/** PATCH /notifications/:id/read */
export const readOne = asyncHandler(async (req, res) => {
  const row = await service.markRead(req.auth.userId, req.params.id)
  return ok(res, row, 'Notification marked read')
})

/** POST /notifications/read-all */
export const readAll = asyncHandler(async (req, res) => {
  const updated = await service.markAllRead(req.auth.userId)
  return ok(res, { updated }, 'All notifications marked read')
})
