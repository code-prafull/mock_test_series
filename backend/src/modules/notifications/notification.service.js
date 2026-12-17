import { Notification, NOTIFICATION_TYPE } from './notification.model.js'
import { User } from '../users/user.model.js'
import { ROLES } from '../users/roles.js'
import { Exam, EXAM_STATUS } from '../exams/exam.model.js'
import { ApiError } from '../../utils/ApiError.js'
import { emitToUser } from '../../realtime/io.js'
import { logger } from '../../config/logger.js'
import { env } from '../../config/env.js'

// Re-exported so callers fan out with the same vocabulary the model defines
// — importing the type list from two places is how drift starts.
export { NOTIFICATION_TYPE, NOTIFICATION_TYPES } from './notification.model.js'

/**
 * In-app notifications (PRD 8.15).
 *
 * Two rules shape everything here:
 *
 *   1. **A notification failure never breaks the business operation.** An
 *      examiner publishing a paper must not get a 500 because a fan-out
 *      could not be written. Every write is guarded and logged instead.
 *
 *   2. **A fan-out may be replayed without spamming.** Status changes race
 *      the Phase 8 sweep and results can be held and re-released, so inserts
 *      are upserts against the model's unique {userId, type, examId} index.
 *      The second attempt writes nothing rather than a duplicate.
 */

/** Remind students this long before the paper opens (REMINDER_LEAD_MINUTES). */
export const REMINDER_LEAD_MS = env.REMINDER_LEAD_MINUTES * 60_000
/** Miss a tick and the reminder still counts for this long after the start. */
export const REMINDER_GRACE_MS = 2 * 60_000

/* ------------------------------------------------------------------ reads */

function toView(row) {
  return {
    id: row._id.toString(),
    examId: row.examId ? row.examId.toString() : null,
    type: row.type,
    title: row.title,
    body: row.body,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt ? row.createdAt.toISOString() : null,
    isRead: Boolean(row.readAt),
  }
}

/** Everyone entitled to sit this paper right now. */
async function assignedStudentIds(exam) {
  if (!exam.assignedGroups?.length) return []

  const rows = await User.find({
    role: ROLES.STUDENT,
    isActive: true,
    $or: exam.assignedGroups.map((group) => ({
      semester: group.semester,
      section: group.section,
    })),
  })
    .select('_id')
    .lean()

  return rows.map((row) => row._id)
}

/* ----------------------------------------------------------------- write */

/**
 * The words a student sees for each event (PRD 8.15).
 *
 * Kept in one place so the sweep, the lifecycle transition and the results
 * release cannot drift into three different phrasings for the same news.
 */
export function notificationCopy(type, exam) {
  const title = exam.title ?? 'an examination'
  switch (type) {
    case NOTIFICATION_TYPE.EXAM_ANNOUNCED:
      return {
        title: 'Examination announced',
        body: `"${title}" has been scheduled. Review its instructions before you sit it.`,
      }
    case NOTIFICATION_TYPE.EXAM_REMINDER:
      return {
        title: 'Examination starting soon',
        body: `"${title}" opens shortly. Keep this tab ready.`,
      }
    case NOTIFICATION_TYPE.EXAM_STARTED:
      return {
        title: 'Examination started',
        body: `"${title}" is live now.`,
      }
    case NOTIFICATION_TYPE.EXAM_COMPLETED:
      return {
        title: 'Examination completed',
        body: `"${title}" has closed. Your submission has been recorded.`,
      }
    case NOTIFICATION_TYPE.RESULTS_PUBLISHED:
      return {
        title: 'Results published',
        body: `Results for "${title}" are now available.`,
      }
    default:
      return { title: 'Examination update', body: `"${title}" has changed.` }
  }
}

/**
 * Fans one examination event out to every assigned student.
 *
 * `copy` defaults to the shared wording above; pass one only when the
 * message genuinely differs from the standard line.
 *
 * Returns how many rows were actually written. Never throws — see rule 1.
 */
export async function notifyStudents(exam, type, copy = null) {
  const { title, body } = copy ?? notificationCopy(type, exam)
  try {
    const userIds = await assignedStudentIds(exam)
    if (userIds.length === 0) return 0

    const examId = exam._id
    const operations = userIds.map((userId) => ({
      updateOne: {
        filter: { userId, type, examId },
        update: { $setOnInsert: { userId, type, examId, title, body } },
        upsert: true,
      },
    }))

    // `ordered: false` so one already-present row cannot abort the rest, and
    // duplicate-key is the *expected* outcome of a replay, not an error.
    const result = await Notification.bulkWrite(operations, { ordered: false })

    // Tell anyone listening right now rather than making them wait for a poll.
    // The payload is exactly what the toast shows — no fetch needed to render it.
    for (const userId of userIds) {
      emitToUser(userId, 'notification:new', { examId: examId.toString(), type, title, body })
    }

    const written = result.upsertedCount ?? 0
    if (written > 0) {
      logger.debug({ examId: examId.toString(), type, written }, 'Notifications fanned out')
    }
    return written
  } catch (error) {
    logger.error({ err: error, examId: String(exam._id), type }, 'Notification fan-out failed')
    return 0
  }
}

/**
 * Reminds every student whose paper is about to open (PRD 8.15 "upcoming
 * examination reminders").
 *
 * The `reminderSentAt` claim is what makes this safe to run every tick: the
 * update only matches while the flag is still null, so two ticks — or two
 * process instances — cannot both send. It is written *before* the fan-out on
 * purpose: a crash after the claim costs one reminder, where a crash after
 * the send would repeat it forever.
 */
export async function sendUpcomingReminders({ now = new Date() } = {}) {
  const windowStart = new Date(now.getTime() - REMINDER_GRACE_MS)
  const windowEnd = new Date(now.getTime() + REMINDER_LEAD_MS)

  const due = await Exam.find({
    status: EXAM_STATUS.SCHEDULED,
    reminderSentAt: null,
    startTime: { $gt: windowStart, $lte: windowEnd },
  }).select('_id title startTime assignedGroups')

  let reminded = 0
  for (const exam of due) {
    const claimed = await Exam.findOneAndUpdate(
      { _id: exam._id, reminderSentAt: null, startTime: { $gt: windowStart, $lte: windowEnd } },
      { $set: { reminderSentAt: now } },
      { new: true },
    )
    if (!claimed) continue // another tick or instance took it

    const minutes = Math.max(1, Math.round((exam.startTime.getTime() - now.getTime()) / 60_000))
    await notifyStudents(exam, NOTIFICATION_TYPE.EXAM_REMINDER, {
      title: `Starting in about ${minutes} minute${minutes === 1 ? '' : 's'}`,
      body: `"${exam.title}" opens shortly. Keep this tab ready.`,
    })
    reminded += 1
  }

  return { due: due.length, reminded }
}

/* ----------------------------------------------------------------- reads */

/** The caller's inbox, newest first, with the unread total beside it. */
export async function list(userId, { page = 1, limit = 20, unreadOnly = false } = {}) {
  const filter = { userId }
  if (unreadOnly) filter.readAt = null

  const [rows, total, unreadCount] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ userId, readAt: null }),
  ])

  return {
    items: rows.map(toView),
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      hasNext: page * limit < total,
      hasPrev: page > 1,
    },
    unreadCount,
  }
}

/** Cheap badge read for the header — one indexed count, no document fetch. */
export async function unreadCount(userId) {
  return Notification.countDocuments({ userId, readAt: null })
}

/**
 * Marks one notification read. Scoped to the caller in the filter itself, so
 * a guessed id belonging to someone else simply matches nothing — the same
 * 404 as a bad id, which leaks nothing about whose inbox it is.
 *
 * Already-read is not an error: a double-click must not fail.
 */
export async function markRead(userId, id) {
  const row = await Notification.findOneAndUpdate(
    { _id: id, userId, readAt: null },
    { $set: { readAt: new Date() } },
    { new: true },
  )
  const found = row ?? (await Notification.findOne({ _id: id, userId }).lean())
  if (!found) throw ApiError.notFound('Notification not found')
  return toView(found)
}

/** Marks the whole inbox read. Returns how many changed. */
export async function markAllRead(userId) {
  const result = await Notification.updateMany(
    { userId, readAt: null },
    { $set: { readAt: new Date() } },
  )
  return result.modifiedCount ?? 0
}

export default { list, unreadCount, markRead, markAllRead, notifyStudents, sendUpcomingReminders }
