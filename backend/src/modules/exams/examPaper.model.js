import mongoose from 'mongoose'

import { questionSnapshotSchema } from '../questions/question.model.js'

const { Schema, model } = mongoose

/**
 * One question placed on one examination paper (PRD 10.5).
 *
 * `questionSnapshot` is written when the question is attached and refreshed
 * only while the owning examination is still DRAFT. Marks are per-paper so
 * the same bank question can carry different weight in two examinations.
 */
const examQuestionSchema = new Schema(
  {
    examId: { type: Schema.Types.ObjectId, ref: 'Exam', required: true },
    questionId: { type: Schema.Types.ObjectId, ref: 'Question', required: true },

    displayOrder: { type: Number, required: true, min: 1, max: 10_000 },

    marks: { type: Number, required: true, min: 0, max: 1000 },
    negativeMarks: { type: Number, default: 0, min: 0, max: 1000 },

    questionSnapshot: { type: questionSnapshotSchema, required: true },

    addedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
)

// The paper read: every row of one exam, in order.
examQuestionSchema.index({ examId: 1, displayOrder: 1 })
// A question may only appear once on a given paper.
examQuestionSchema.index({ examId: 1, questionId: 1 }, { unique: true })
// Used when a bank question is edited or deleted.
examQuestionSchema.index({ questionId: 1 })

export const ExamQuestion = model('ExamQuestion', examQuestionSchema)
export default ExamQuestion
