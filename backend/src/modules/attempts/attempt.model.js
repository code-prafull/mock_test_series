import mongoose from 'mongoose'

const { Schema, model } = mongoose

/**
 * Attempt lifecycle (PRD 10.6).
 *
 * IN_PROGRESS       — the clock is running.
 * SUBMITTED          — the student finalised manually before the deadline.
 * EXPIRED            — the server deadline passed and the attempt was finalised.
 * EVALUATION_PENDING — finalised, waiting for the marking pass.
 * EVALUATED          — marks are on the result document.
 */
export const ATTEMPT_STATUS = Object.freeze({
  IN_PROGRESS: 'IN_PROGRESS',
  SUBMITTED: 'SUBMITTED',
  EXPIRED: 'EXPIRED',
  EVALUATION_PENDING: 'EVALUATION_PENDING',
  EVALUATED: 'EVALUATED',
})

export const ATTEMPT_STATUSES = Object.values(ATTEMPT_STATUS)

/** States in which the student may still write answers. */
export const OPEN_ATTEMPT_STATUSES = Object.freeze([ATTEMPT_STATUS.IN_PROGRESS])

/** States that mean "this attempt is finished for good". */
export const CLOSED_ATTEMPT_STATUSES = Object.freeze([
  ATTEMPT_STATUS.SUBMITTED,
  ATTEMPT_STATUS.EXPIRED,
  ATTEMPT_STATUS.EVALUATION_PENDING,
  ATTEMPT_STATUS.EVALUATED,
])

export const SUBMISSION_REASONS = Object.freeze(['MANUAL', 'EXPIRED', 'AUTOSUBMIT'])

const attemptSchema = new Schema(
  {
    examId: { type: Schema.Types.ObjectId, ref: 'Exam', required: true, index: true },
    studentId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },

    startedAt: { type: Date, required: true },
    /** Absolute server deadline. The browser clock is never trusted (PRD 8.10). */
    expiresAt: { type: Date, required: true, index: true },
    submittedAt: { type: Date, default: null },

    status: { type: String, enum: ATTEMPT_STATUSES, default: ATTEMPT_STATUS.IN_PROGRESS, index: true },

    obtainedMarks: { type: Number, default: null },
    submissionReason: { type: String, enum: SUBMISSION_REASONS, default: null },

    /** Feeds the live monitoring dashboard (PRD 8.11). */
    lastActivityAt: { type: Date, default: null },

    /** Denormalised so monitoring does not count answers on every poll. */
    answeredCount: { type: Number, default: 0, min: 0 },

    /**
     * Proctoring (PRD 8.11): how often the candidate left the paper —
     * tab switches and window blurs. The client reports them; this counter
     * is what the invigilator's room and the results view read.
     */
    tabSwitches: { type: Number, default: 0, min: 0 },

    /**
     * Recent violation events, newest last, capped at `MAX_VIOLATIONS` so a
     * client that fires in a loop cannot grow this document without bound.
     * Only types worth an audit trail land here; counts live above.
     */
    violations: {
      type: [{ _id: false, type: { type: String, maxlength: 40 }, at: { type: Date } }],
      default: [],
    },
  },
  { timestamps: true },
)

/** Oldest events fall off first — the report keeps the most recent ones. */
export const MAX_VIOLATIONS = 50

// One student sits a given examination exactly once. This unique index is the
// real duplicate-attempt defence: two racing "start" requests cannot both win.
attemptSchema.index({ examId: 1, studentId: 1 }, { unique: true })

// The expiry sweep: "which open attempts are past their deadline?"
attemptSchema.index({ status: 1, expiresAt: 1 })

// Monitoring read: every attempt of one exam, newest activity first.
attemptSchema.index({ examId: 1, status: 1, lastActivityAt: -1 })

attemptSchema.set('toJSON', { virtuals: true })

export const Attempt = model('Attempt', attemptSchema)
export default Attempt
