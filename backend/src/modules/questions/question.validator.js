import { z } from 'zod'

import { UPLOAD_FOLDER } from '../../config/cloudinary.js'
import { OPTION_IDS, DIFFICULTIES } from './question.model.js'

/**
 * Question bank validation (PRD 8.7).
 *
 * Shapes and self-contained rules live here; rules that need the stored
 * record (correct option membership, penalty vs. marks) are enforced in the
 * service, because a partial update may supply only one side of the pair.
 *
 * `z.object` strips unknown keys, so `createdBy` cannot be smuggled in.
 */

/** A stored image reference. The URL is never accepted from the client. */
const mediaInput = z
  .object({
    publicId: z.string().trim().min(1).max(300),
    width: z.number().int().positive().max(20_000).nullish(),
    height: z.number().int().positive().max(20_000).nullish(),
    format: z.string().trim().max(20).nullish(),
    bytes: z.number().int().min(0).max(6_000_000).nullish(),
  })
  .refine((value) => value.publicId.startsWith(`${UPLOAD_FOLDER}/`), {
    message: 'Unknown image reference',
    path: ['publicId'],
  })

const optionInput = z.object({
  id: z.enum(OPTION_IDS),
  text: z.string().trim().max(1000).default(''),
  media: mediaInput.nullish(),
})

const questionFields = {
  questionText: z.string().trim().min(1, 'Question text is required').max(4000),
  questionMedia: mediaInput.nullish(),

  options: z.array(optionInput).length(4, 'A question needs four options (A, B, C, D)'),
  correctOptionId: z.enum(OPTION_IDS),

  marks: z.coerce.number().int().min(1, 'Marks must be at least 1').max(1000),
  negativeMarks: z.coerce.number().min(0).max(1000).optional(),

  difficulty: z.enum(DIFFICULTIES).optional(),
  subject: z.string().trim().min(1, 'Subject is required').max(120),
  topic: z.string().trim().min(1, 'Topic is required').max(120),
  explanation: z.string().trim().max(2000).optional(),
}

const hasFourDistinctOptions = (options) =>
  options.length === 4 && new Set(options.map((option) => option.id)).size === 4

const everyOptionHasContent = (options) =>
  options.every((option) => option.text.trim().length > 0 || Boolean(option.media))

const questionObject = z.object(questionFields)

export const createQuestionSchema = questionObject
  .refine((value) => hasFourDistinctOptions(value.options), {
    message: 'Options must be A, B, C and D, each exactly once',
    path: ['options'],
  })
  .refine((value) => everyOptionHasContent(value.options), {
    message: 'Every option needs text or an image',
    path: ['options'],
  })

export const updateQuestionSchema = questionObject
  .partial()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one field to update',
  })
  .refine((value) => value.options === undefined || hasFourDistinctOptions(value.options), {
    message: 'Options must be A, B, C and D, each exactly once',
    path: ['options'],
  })
  .refine((value) => value.options === undefined || everyOptionHasContent(value.options), {
    message: 'Every option needs text or an image',
    path: ['options'],
  })

export const listQuestionsSchema = z.object({
  q: z.string().trim().max(120).optional(),
  subject: z.string().trim().max(120).optional(),
  topic: z.string().trim().max(120).optional(),
  difficulty: z.enum(DIFFICULTIES).optional(),
  /** `mine=true` narrows a shared bank to the caller's own questions. */
  mine: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
})

/**
 * POST /questions/import — bulk JSON import (PRD 8.7).
 *
 * The rows are deliberately typed as `unknown` and validated one at a time
 * in the service. Validating the array as a whole would let a single bad row
 * reject the entire batch with a 400, which is exactly the all-or-nothing
 * behaviour the per-item report exists to avoid.
 */
export const importQuestionsSchema = z.object({
  questions: z
    .array(z.unknown())
    .min(1, 'There are no questions to import')
    .max(200, 'Import at most 200 questions at a time'),
})

export default { createQuestionSchema, updateQuestionSchema, listQuestionsSchema, importQuestionsSchema }
