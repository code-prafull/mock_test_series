import { z } from 'zod'

/**
 * A bare `YYYY-MM-DD` means "that whole day" to whoever typed it, so `to`
 * has to reach the end of it. Without this `to=2026-12-17` becomes midnight
 * and silently matches nothing that happened during the day — which looks
 * exactly like "no activity", the one reading we must not produce.
 */
function endOfUtcDay(value) {
  const date = new Date(value)
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(value).trim())) {
    date.setUTCHours(23, 59, 59, 999)
  }
  return date
}

/** GET /audit — the activity trail (PRD 8.16). */
export const listAuditSchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  action: z.string().trim().max(80).optional(),
  targetType: z.string().trim().max(60).optional(),
  // Dates arrive as ISO strings; an unparseable one is a 400, not a silent
  // "no results", because those look identical to the reader otherwise.
  from: z.coerce.date().optional(),
  to: z.coerce.date().transform(endOfUtcDay).optional(),
  q: z.string().trim().max(80).optional(),
})

export default { listAuditSchema }
