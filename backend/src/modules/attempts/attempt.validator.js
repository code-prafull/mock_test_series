import { z } from 'zod'

import { OPTION_IDS } from '../questions/question.model.js'

/**
 * Attempt validation (PRD 8.10 / 11 — Attempts and Answers).
 *
 * Attempt and question ids live in the path and are checked by the service
 * against ownership and paper membership, which is where the real security
 * boundary sits; these schemas only shape the payload.
 */

/** PUT /attempts/:attemptId/answers/:questionId */
export const saveAnswerSchema = z
  .object({
    /**
     * Omit to leave the selection untouched; send null to clear it.
     * The distinction matters for the mark-for-review-only case.
     */
    selectedOptionId: z.enum(OPTION_IDS).nullable().optional(),
    isMarkedForReview: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide an answer or a review flag',
  })

/** POST /attempts/:attemptId/submit */
export const submitAttemptSchema = z
  .object({
    /** The student confirms first in the UI (PRD 8.9); the server records why. */
    reason: z.enum(['MANUAL']).optional(),
  })
  .optional()

/**
 * POST /attempts/:attemptId/violations — proctoring report (PRD 8.11).
 *
 * The count is derived server-side from the attempt, never taken from the
 * payload: a client can only say *what* happened, not *how many times* it
 * has happened already.
 */
export const reportViolationSchema = z.object({
  type: z.enum(['TAB_SWITCH', 'WINDOW_BLUR', 'COPY_BLOCKED', 'PASTE_BLOCKED', 'SHORTCUT_BLOCKED'], {
    errorMap: () => ({ message: 'Unknown violation type' }),
  }),
})

export default { saveAnswerSchema, submitAttemptSchema, reportViolationSchema }
