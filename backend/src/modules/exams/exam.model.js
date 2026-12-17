import mongoose from 'mongoose'

const { Schema, model } = mongoose

/** PRD 8.6 — Examination status. */
export const EXAM_STATUS = Object.freeze({
  DRAFT: 'DRAFT',
  SCHEDULED: 'SCHEDULED',
  LIVE: 'LIVE',
  PAUSED: 'PAUSED',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
  RESULTS_PUBLISHED: 'RESULTS_PUBLISHED',
})

export const EXAM_STATUSES = Object.values(EXAM_STATUS)

/**
 * Allowed transitions. Enforced in the service so an illegal change such as
 * DRAFT → LIVE is impossible even if a client sends the wrong status.
 */
export const EXAM_TRANSITIONS = Object.freeze({
  [EXAM_STATUS.DRAFT]: [EXAM_STATUS.SCHEDULED, EXAM_STATUS.CANCELLED],
  [EXAM_STATUS.SCHEDULED]: [EXAM_STATUS.LIVE, EXAM_STATUS.CANCELLED, EXAM_STATUS.COMPLETED],
  [EXAM_STATUS.LIVE]: [EXAM_STATUS.PAUSED, EXAM_STATUS.COMPLETED, EXAM_STATUS.CANCELLED],
  [EXAM_STATUS.PAUSED]: [EXAM_STATUS.LIVE, EXAM_STATUS.COMPLETED, EXAM_STATUS.CANCELLED],
  [EXAM_STATUS.COMPLETED]: [EXAM_STATUS.RESULTS_PUBLISHED],
  // RESULTS_PUBLISHED -> COMPLETED exists so the HOD can hold results again
  // (PRD 8.13) without the examination claiming they are still out.
  [EXAM_STATUS.RESULTS_PUBLISHED]: [EXAM_STATUS.COMPLETED],
  [EXAM_STATUS.CANCELLED]: [],
})

const assignedGroupSchema = new Schema(
  {
    semester: { type: Number, required: true, min: 1, max: 8 },
    section: { type: String, required: true, uppercase: true, trim: true, maxlength: 10 },
  },
  { _id: false },
)

/**
 * Examination definition (PRD 8.6 / 10.3).
 *
 * Students are assigned by semester + section (confirmed decision).
 * `facultyIds` are the faculty who co-manage and monitor the exam.
 */
const examSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, trim: true, maxlength: 1000, default: '' },
    instructions: { type: String, trim: true, maxlength: 4000, default: '' },

    /** Minutes. */
    duration: { type: Number, required: true, min: 1, max: 600 },

    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true },

    totalMarks: { type: Number, required: true, min: 1, max: 10_000 },
    passingMarks: { type: Number, required: true, min: 0, max: 10_000 },

    negativeMarkingEnabled: { type: Boolean, default: false },
    negativeMarks: { type: Number, default: 0, min: 0, max: 100 },

    status: { type: String, enum: EXAM_STATUSES, default: EXAM_STATUS.DRAFT, index: true },

    /** Who may sit this exam. */
    assignedGroups: { type: [assignedGroupSchema], default: [] },

    /** Faculty allowed to manage/monitor it. Always includes the creator. */
    facultyIds: { type: [Schema.Types.ObjectId], ref: 'User', default: [] },

    questionOrder: { type: String, enum: ['SEQUENTIAL', 'RANDOM'], default: 'SEQUENTIAL' },
    optionOrder: { type: String, enum: ['SEQUENTIAL', 'RANDOM'], default: 'SEQUENTIAL' },

    resultVisibility: { type: String, enum: ['IMMEDIATE', 'CONTROLLED'], default: 'CONTROLLED' },

    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    /** DRAFT -> SCHEDULED, i.e. the paper went out. */
    publishedAt: { type: Date, default: null },
    /** Results -> students (PRD 8.13). Separate from `publishedAt`. */
    resultsPublishedAt: { type: Date, default: null },
    /**
     * Claim stamp for the "starting soon" reminder (PRD 8.15). null means the
     * reminder is still owed; a timestamp means it has been sent, so the
     * sweep can run every tick without telling anyone twice.
     */
    reminderSentAt: { type: Date, default: null },

    /** Incremented whenever the status changes — used for optimistic checks. */
    revision: { type: Number, default: 0 },
  },
  { timestamps: true },
)

// The hot query: "which exams are live for semester 5 section A?"
examSchema.index({ status: 1, startTime: 1, endTime: 1 })
examSchema.index({ assignedGroups: 1 })
examSchema.index({ createdBy: 1, status: -1 })

examSchema.virtual('isRunning').get(function isRunning() {
  const now = Date.now()
  return this.status === EXAM_STATUS.LIVE && this.startTime <= now && now <= this.endTime
})

examSchema.set('toJSON', { virtuals: true })

export const Exam = model('Exam', examSchema)
export default Exam
