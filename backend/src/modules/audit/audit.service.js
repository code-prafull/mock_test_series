import { AuditLog } from './audit.model.js'
import { logger } from '../../config/logger.js'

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
