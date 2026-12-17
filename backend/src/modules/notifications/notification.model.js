import mongoose from 'mongoose'

const { Schema, model } = mongoose

/**
 * In-app notification (PRD 8.15).
 *
 * The initial release is deliberately in-app only — PRD 8.15 defers email and
 * SMS to a later release, so there is no delivery provider to abstract over
 * and nothing here may fail because a third party is unreachable.
 *
 * Every row is scoped to one examination. That is what makes the compound
 * unique index meaningful: a fan-out can be replayed — a status change racing
 * the sweep, an examiner holding and re-releasing results — without the same
 * student being told the same thing twice.
 */
export const NOTIFICATION_TYPE = Object.freeze({
  /** The paper was published and the window is now open to sit it. */
  EXAM_ANNOUNCED: 'EXAM_ANNOUNCED',
  /** The paper starts shortly (fired by the reminder job, PRD 8.15). */
  EXAM_REMINDER: 'EXAM_REMINDER',
  EXAM_STARTED: 'EXAM_STARTED',
  /** Either the examiner closed it or the clock did (Phase 8 sweep). */
  EXAM_COMPLETED: 'EXAM_COMPLETED',
  RESULTS_PUBLISHED: 'RESULTS_PUBLISHED',
})

export const NOTIFICATION_TYPES = Object.values(NOTIFICATION_TYPE)

const notificationSchema = new Schema(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    examId: { type: Schema.Types.ObjectId, ref: 'Exam', required: true },

    type: { type: String, enum: NOTIFICATION_TYPES, required: true },

    title: { type: String, required: true, trim: true, maxlength: 160 },
    body: { type: String, trim: true, maxlength: 500, default: '' },

    /** null while unread. A timestamp rather than a boolean so "when did I
     *  see this" is answerable without a second table. */
    readAt: { type: Date, default: null },
  },
  // Append-only: notifications are never edited, only read.
  { timestamps: { createdAt: true, updatedAt: false } },
)

// The replay guard — see the schema comment.
notificationSchema.index({ userId: 1, type: 1, examId: 1 }, { unique: true })

// The inbox query: newest first, unread first is *not* wanted — chronological
// order is what a person expects when they come back to a list.
notificationSchema.index({ userId: 1, createdAt: -1 })
// "How many do I still have to deal with?" — covers it without a count scan.
notificationSchema.index({ userId: 1, readAt: 1 })

export const Notification = model('Notification', notificationSchema)
export default Notification
