import mongoose from 'mongoose'

const { Schema, model } = mongoose

/**
 * Append-only activity log (PRD 10.9 / 8.16).
 * There is no update or delete path in the application code on purpose:
 * audit records must not be modifiable by normal operations.
 */
const auditLogSchema = new Schema(
  {
    actorId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    actorRole: { type: String, default: null },

    action: { type: String, required: true, maxlength: 80 },
    targetType: { type: String, default: null, maxlength: 60 },
    targetId: { type: String, default: null, maxlength: 120 },

    metadata: { type: Schema.Types.Mixed, default: {} },

    ip: { type: String, default: null },
    userAgent: { type: String, default: null },
  },
  { timestamps: { createdAt: true, updatedAt: false } },
)

auditLogSchema.index({ action: 1, createdAt: -1 })
auditLogSchema.index({ actorId: 1, createdAt: -1 })
auditLogSchema.index({ targetType: 1, targetId: 1, createdAt: -1 })
// Retention prune: "everything older than the window" needs this to stay a
// range delete rather than a collection scan.
auditLogSchema.index({ createdAt: 1 })

export const AuditLog = model('AuditLog', auditLogSchema)
export default AuditLog
