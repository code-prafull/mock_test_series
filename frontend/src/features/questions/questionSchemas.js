import { z } from 'zod'
import { ACCEPTED_IMAGE_TYPES, MAX_IMAGE_SIZE_BYTES } from '../../constants'

/** The bank only ever holds four options, labelled A–D (PRD 8.7). */
export const OPTION_IDS = ['A', 'B', 'C', 'D']
export const DIFFICULTIES = ['EASY', 'MEDIUM', 'HARD']

/**
 * Media as the upload endpoint returns it. Only `publicId` and `url` matter
 * to us — the rest is metadata for the preview.
 */
const mediaSchema = z.object({
  publicId: z.string().min(1),
  url: z.string().min(1),
  width: z.number().nullish(),
  height: z.number().nullish(),
  format: z.string().nullish(),
  bytes: z.number().nullish(),
})

/**
 * Mirrors the server schema so the common mistakes are caught before a
 * round-trip. The server stays authoritative — this is a courtesy, not a
 * contract.
 */
export const questionSchema = z
  .object({
    questionText: z.string().trim().min(1, 'Question text is required').max(4000),
    questionMedia: mediaSchema.nullish(),
    options: z
      .array(
        z.object({
          id: z.enum(OPTION_IDS),
          text: z.string().trim().max(1000).default(''),
          media: mediaSchema.nullish(),
        }),
      )
      .length(4, 'A question always has exactly four options'),
    correctOptionId: z.enum(OPTION_IDS),
    marks: z.coerce.number().int().min(1, 'Marks must be at least 1').max(1000),
    negativeMarks: z.coerce.number().min(0, 'Penalty cannot be negative').max(1000).default(0),
    difficulty: z.enum(DIFFICULTIES).default('MEDIUM'),
    subject: z.string().trim().min(1, 'Subject is required').max(120),
    topic: z.string().trim().min(1, 'Topic is required').max(120),
    explanation: z.string().trim().max(2000).default(''),
  })
  .refine((value) => value.options.every((option) => option.text.trim().length > 0 || option.media), {
    message: 'Every option needs text or an image',
    path: ['options'],
  })
  .refine((value) => value.negativeMarks <= value.marks, {
    message: 'The penalty cannot exceed the marks awarded',
    path: ['negativeMarks'],
  })

export const DEFAULT_QUESTION = {
  questionText: '',
  questionMedia: null,
  options: OPTION_IDS.map((id) => ({ id, text: '', media: null })),
  correctOptionId: 'B',
  marks: 1,
  negativeMarks: 0,
  difficulty: 'MEDIUM',
  subject: '',
  topic: '',
  explanation: '',
}

/**
 * Normalises an API question into form values: options come back in their
 * stored order, so they are re-keyed by id to keep the four rows stable while
 * editing.
 */
export function toFormValues(question) {
  if (!question) return DEFAULT_QUESTION

  return {
    questionText: question.questionText ?? '',
    questionMedia: question.questionMedia ?? null,
    options: OPTION_IDS.map((id) => {
      const stored = (question.options ?? []).find((option) => option.id === id)
      return { id, text: stored?.text ?? '', media: stored?.media ?? null }
    }),
    correctOptionId: question.correctOptionId ?? 'B',
    marks: question.marks ?? 1,
    negativeMarks: question.negativeMarks ?? 0,
    difficulty: question.difficulty ?? 'MEDIUM',
    subject: question.subject ?? '',
    topic: question.topic ?? '',
    explanation: question.explanation ?? '',
  }
}

/** Client-side gate so an obvious mistake never reaches the network. */
export function validateImageFile(file) {
  if (!file) return 'Choose an image first'
  if (!ACCEPTED_IMAGE_TYPES.includes(file.type)) return 'Use a JPG, PNG or WebP image'
  if (file.size > MAX_IMAGE_SIZE_BYTES) return 'Image must be 5 MB or smaller'
  return null
}

/** A row with neither text nor an image cannot be answered, so it is flagged. */
export function isEmptyOption(option) {
  return !option?.text?.trim() && !option?.media
}
