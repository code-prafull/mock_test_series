import mongoose from 'mongoose'

import { OPTION_IDS } from '../questions/question.model.js'

const { Schema, model } = mongoose

/**
 * One saved answer inside one attempt (PRD 10.7).
 *
 * The compound unique index on { attemptId, questionId } plus an upsert makes
 * PUT idempotent: a retried request after a network drop overwrites the same
 * document instead of creating a second one.
 *
 * `selectedOptionId` is null while the student has marked the question for
 * review without choosing an option, and `version` is the monotonic counter
 * the client uses to confirm which save it is looking at.
 */
const studentAnswerSchema = new Schema(
  {
    attemptId: { type: Schema.Types.ObjectId, ref: 'Attempt', required: true },
    questionId: { type: Schema.Types.ObjectId, ref: 'Question', required: true },

    selectedOptionId: { type: String, enum: [...OPTION_IDS, null], default: null },
    isMarkedForReview: { type: Boolean, default: false },

    answeredAt: { type: Date, default: null },
    version: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true },
)

// PRD 10.7 — the idempotency guarantee for answer saving.
studentAnswerSchema.index({ attemptId: 1, questionId: 1 }, { unique: true })

// "Which questions has this student answered?" during evaluation.
studentAnswerSchema.index({ attemptId: 1, selectedOptionId: 1 })

export const StudentAnswer = model('StudentAnswer', studentAnswerSchema)
export default StudentAnswer
