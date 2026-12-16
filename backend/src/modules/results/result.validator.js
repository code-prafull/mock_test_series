import { z } from 'zod'

/** GET /exams/:examId/results — reporting filters (PRD 8.13). */
export const listResultsSchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  semester: z.coerce.number().int().min(1).max(8).optional(),
  section: z.string().trim().toUpperCase().min(1).max(10).optional(),
})

/** POST /exams/:examId/results/evaluate */
export const evaluateSchema = z.object({
  /** Re-grade every attempt against the current paper (PRD 8.13). */
  recalculate: z.boolean().default(false),
})

/** GET /results/mine */
export const myResultsSchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
})

export default { listResultsSchema, evaluateSchema, myResultsSchema }
