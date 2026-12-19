import { AuditLog } from './audit.model.js'
import { logger } from '../../config/logger.js'
import { escapeRegex } from '../../utils/pagination.js'

/**
 * The actor for work with no human behind it: background sweeps, seeds,
 * migrations. PRD 8.16 requires an actor on every entry, and "the clock did
 * this" is itself the honest answer — a null id with role SYSTEM records that
 * nobody clicked, rather than pretending a person was responsible.
 */
export const SYSTEM_ACTOR = Object.freeze({ userId: null, role: 'SYSTEM' })

/**
 * Records an important activity (PRD 8.16).
 *
 * Never throws: an audit failure must not break the business operation it
 * is describing. Failures are logged instead.
 */
export async function recordAudit({ actorId = null, actorRole = null, action, targetType = null, targetId = null, metadata = {}, req = null }) {
  try {
    await AuditLog.create({
      actorId,
      actorRole,
      action,
      targetType,
      targetId: targetId == null ? null : String(targetId),
      metadata,
      ip: req?.ip ?? req?.headers?.['x-forwarded-for'] ?? null,
      userAgent: req?.headers?.['user-agent'] ?? null,
    })
  } catch (error) {
    logger.error({ err: error, action }, 'Failed to write audit log')
  }
}

export default recordAudit

/* ------------------------------------------------------------------ reads */

/** How much history the log keeps — older entries are housekeeping, not data. */
export const AUDIT_RETENTION_DAYS = 7

/**
 * Drops everything older than the retention window (PRD 8.16 housekeeping).
 *
 * The log is a trail of *recent* activity, not an archive: a year of logins
 * buries the entry an investigator is looking for and grows without bound.
 * Idempotent — a second pass over the same window finds nothing to remove.
 */
export async function pruneAuditLogs({
  olderThanDays = AUDIT_RETENTION_DAYS,
  now = new Date(),
} = {}) {
  const cutoff = new Date(now.getTime() - olderThanDays * 24 * 60 * 60 * 1000)
  const result = await AuditLog.deleteMany({ createdAt: { $lt: cutoff } })
  return { cutoff: cutoff.toISOString(), removed: result.deletedCount }
}

/**
 * The activity trail, newest first (PRD 8.16).
 *
 * Actor is populated so the list reads as a person rather than an ObjectId;
 * rows written by a sweep have `actorId: null` and carry `SYSTEM` in
 * `actorRole` instead, which is what `toView` falls back to.
 *
 * Filters mirror what PRD 8.16 asks a reader to be able to answer: *what*
 * happened (`action`), *what* it touched (`targetType` / `q`), and *when*
 * (`from` / `to`).
 */
export async function list({
  page = 1,
  limit = 25,
  action = null,
  targetType = null,
  from = null,
  to = null,
  q = null,
  now = new Date(),
} = {}) {
  const filter = {}
  if (action) filter.action = action
  if (targetType) filter.targetType = targetType

  // The reader only ever sees AUDIT_RETENTION_DAYS of history. The window is
  // applied here as well as by the sweep, so the page can never show a row
  // the next prune is about to delete — and a caller asking for older data
  // gets the same answer the retention policy gives: it is not kept.
  const cutoff = new Date(now.getTime() - AUDIT_RETENTION_DAYS * 24 * 60 * 60 * 1000)
  const requestedFrom = from ? new Date(from) : null
  filter.createdAt = { $gte: requestedFrom && requestedFrom > cutoff ? requestedFrom : cutoff }
  if (to) filter.createdAt.$lte = new Date(to)

  if (q) {
    const pattern = new RegExp(escapeRegex(q), 'i')
    filter.$or = [{ action: pattern }, { targetId: pattern }, { 'metadata.title': pattern }]
  }

  const [rows, total] = await Promise.all([
    AuditLog.find(filter)
      .populate('actorId', 'name email role')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    AuditLog.countDocuments(filter),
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
  }
}

/**
 * Every action the log actually holds, for the filter menu. Read from the
 * collection rather than a hardcoded list so a new audit point added later
 * shows up here without a second edit.
 */
export async function knownActions() {
  const rows = await AuditLog.distinct('action')
  return rows.sort()
}

function toView(row) {
  const actor = row.actorId
  return {
    id: row._id.toString(),
    // A populated actor is a document; a sweep's is null and the role says so.
    actorId: actor ? actor._id.toString() : null,
    actorName: actor ? actor.name : row.actorId == null ? SYSTEM_ACTOR.role : null,
    actorEmail: actor ? actor.email : null,
    actorRole: row.actorRole ?? actor?.role ?? null,
    action: row.action,
    targetType: row.targetType,
    targetId: row.targetId,
    metadata: row.metadata ?? {},
    ip: row.ip,
    userAgent: row.userAgent,
    createdAt: row.createdAt ? row.createdAt.toISOString() : null,
  }
}
