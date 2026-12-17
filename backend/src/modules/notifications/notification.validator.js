import { z } from 'zod'

/** GET /notifications — the caller's own inbox. */
export const listNotificationsSchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  // Query strings arrive as text; parse rather than trust a loose boolean.
  unreadOnly: z.enum(['true', 'false']).optional(),
})

export default { listNotificationsSchema }
