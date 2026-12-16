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

export default { saveAnswerSchema, submitAttemptSchema }
