import mongoose from 'mongoose'

const { Schema, model } = mongoose

/**
 * Evaluation outcome for one attempt (PRD 10.8 / 8.12).
 *
 * `resultStatus` is the pass/fail verdict computed from the answer key.
 * Publication is tracked separately by `publishedAt`: `null` means the HOD is
 * holding these results, a date means students may read them (PRD 8.13).
 */
export const RESULT_STATUS = Object.freeze({
  PASS: 'PASS',
  FAIL: 'FAIL',
})

export const RESULT_STATUSES = Object.values(RESULT_STATUS)

const resultSchema = new Schema(
  {
    examId: { type: Schema.Types.ObjectId, ref: 'Exam', required: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    attemptId: { type: Schema.Types.ObjectId, ref: 'Attempt', required: true },

    /* --- PRD 8.12 evaluation output --- */
    totalQuestions: { type: Number, required: true, min: 0 },
    attemptedQuestions: { type: Number, required: true, min: 0 },
    correctAnswers: { type: Number, required: true, min: 0 },
    incorrectAnswers: { type: Number, required: true, min: 0 },
    unanswered: { type: Number, required: true, min: 0 },

    obtainedMarks: { type: Number, required: true },
    totalMarks: { type: Number, required: true, min: 0 },
    percentage: { type: Number, required: true },

    resultStatus: { type: String, enum: RESULT_STATUSES, required: true, index: true },

    /** Null while held; set when the HOD releases the results (PRD 8.13). */
    publishedAt: { type: Date, default: null },
  },
  { timestamps: true },
)

// One result per attempt, and one per student per examination — the
// recalculate path upserts into these instead of ever duplicating a score.
resultSchema.index({ attemptId: 1 }, { unique: true })
resultSchema.index({ examId: 1, studentId: 1 }, { unique: true })

// Ranking read: "ordered marks for one examination".
resultSchema.index({ examId: 1, obtainedMarks: -1 })

// The student's own result list, and the published-only filter.
resultSchema.index({ studentId: 1, publishedAt: -1 })

resultSchema.set('toJSON', { virtuals: true })

export const Result = model('Result', resultSchema)
export default Result
