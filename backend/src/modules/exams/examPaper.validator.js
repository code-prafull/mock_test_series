import { z } from 'zod'

/**
 * Examination paper validation (PRD 8.8 — paper creation from the bank).
 * Mounted under /exams/:examId/questions with mergeParams.
 */

const questionId = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid question id')

/** POST /exams/:examId/questions — attach bank questions. */
export const attachQuestionsSchema = z.object({
  questionIds: z
    .array(questionId)
    .min(1, 'Select at least one question')
    .max(200, 'Attach at most 200 questions at a time'),
})

/** PATCH /exams/:examId/questions/:questionId — per-paper marks. */
export const updatePaperRowSchema = z
  .object({
    marks: z.coerce.number().int().min(0).max(1000).optional(),
    negativeMarks: z.coerce.number().min(0).max(1000).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one field to update',
  })

/** PUT /exams/:examId/questions/order — full reorder. */
export const reorderPaperSchema = z.object({
  questionIds: z.array(questionId).min(1, 'The paper cannot be reordered while empty'),
})

export default { attachQuestionsSchema, updatePaperRowSchema, reorderPaperSchema }
