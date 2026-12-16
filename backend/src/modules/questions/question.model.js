import mongoose from 'mongoose'

const { Schema, model } = mongoose

/** Single-correct MCQ with four labelled options (PRD 8.7 — initial release). */
export const OPTION_IDS = Object.freeze(['A', 'B', 'C', 'D'])

export const DIFFICULTIES = Object.freeze(['EASY', 'MEDIUM', 'HARD'])

/**
 * An image reference (PRD 6.6).
 *
 * Only the Cloudinary public id and server-derived URL are stored — never
 * the binary, and never a URL supplied by the client (PRD 12).
 */
const mediaSchema = new Schema(
  {
    publicId: { type: String, required: true, trim: true, maxlength: 300 },
    url: { type: String, required: true, trim: true, maxlength: 1000 },
    width: { type: Number, default: null },
    height: { type: Number, default: null },
    format: { type: String, default: null, maxlength: 20 },
    bytes: { type: Number, default: null },
  },
  { _id: false },
)

const optionSchema = new Schema(
  {
    id: { type: String, required: true, enum: OPTION_IDS },
    text: { type: String, trim: true, maxlength: 1000, default: '' },
    media: { type: mediaSchema, default: null },
  },
  { _id: false },
)

/**
 * The copy of a question that lives inside an examination paper
 * (PRD 10.5 / 8.8).
 *
 * Once the owning examination leaves DRAFT this copy stops being refreshed,
 * so editing the bank question afterwards cannot change a paper that has
 * already been published.
 */
const questionSnapshotSchema = new Schema(
  {
    questionText: { type: String, required: true, trim: true, maxlength: 4000 },
    questionMedia: { type: mediaSchema, default: null },
    options: { type: [optionSchema], default: [] },
    correctOptionId: { type: String, required: true, enum: OPTION_IDS },
    subject: { type: String, trim: true, maxlength: 120, default: '' },
    topic: { type: String, trim: true, maxlength: 120, default: '' },
    difficulty: { type: String, enum: DIFFICULTIES, default: 'MEDIUM' },
    explanation: { type: String, trim: true, maxlength: 2000, default: '' },
  },
  { _id: false },
)

/** Reusable question bank entry (PRD 8.7 / 10.4). */
const questionSchema = new Schema(
  {
    questionText: { type: String, required: true, trim: true, maxlength: 4000 },

    questionMedia: { type: mediaSchema, default: null },

    options: {
      type: [optionSchema],
      default: () => OPTION_IDS.map((id) => ({ id, text: '', media: null })),
      validate: [
        (value) =>
          value.length === OPTION_IDS.length &&
          new Set(value.map((option) => option.id)).size === OPTION_IDS.length,
        'A question needs four distinct options (A, B, C, D)',
      ],
    },

    correctOptionId: { type: String, required: true, enum: OPTION_IDS },

    marks: { type: Number, required: true, min: 1, max: 1000, default: 1 },
    negativeMarks: { type: Number, default: 0, min: 0, max: 1000 },

    difficulty: { type: String, enum: DIFFICULTIES, default: 'MEDIUM', index: true },
    subject: { type: String, required: true, trim: true, maxlength: 120, index: true },
    topic: { type: String, required: true, trim: true, maxlength: 120, index: true },
    explanation: { type: String, trim: true, maxlength: 2000, default: '' },

    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  },
  { timestamps: true },
)

questionSchema.index({ createdBy: 1, createdAt: -1 })
questionSchema.index({ subject: 1, topic: 1, difficulty: 1 })

/**
 * Builds the paper copy of a question.
 * Accepts a Mongoose document or a plain object, which is what lets both the
 * attach path and the "question edited" refresh path share one implementation.
 */
export function buildQuestionSnapshot(question) {
  const doc = typeof question?.toObject === 'function' ? question.toObject() : { ...question }
  return {
    questionText: doc.questionText,
    questionMedia: doc.questionMedia ?? null,
    options: (doc.options ?? []).map((option) => ({
      id: option.id,
      text: option.text ?? '',
      media: option.media ?? null,
    })),
    correctOptionId: doc.correctOptionId,
    subject: doc.subject ?? '',
    topic: doc.topic ?? '',
    difficulty: doc.difficulty ?? 'MEDIUM',
    explanation: doc.explanation ?? '',
  }
}

export const Question = model('Question', questionSchema)
export { mediaSchema, optionSchema, questionSnapshotSchema }
export default Question
