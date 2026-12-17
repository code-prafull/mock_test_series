import mongoose from 'mongoose'
import { ALL_ROLES } from './roles.js'

const { Schema, model } = mongoose

/**
 * Single account collection for all three roles (PRD 10.1).
 * Distinguishing a faculty member from a student is `role`, not a
 * separate collection — this keeps permission checks in one place.
 *
 * Additional fields beyond the PRD list:
 *  - employeeId   faculty identifier (PRD 8.4)
 *  - tokenVersion bumped on password reset / logout-everywhere to revoke
 *                   outstanding refresh tokens (PRD 8.1 token revocation)
 */
const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },

    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 160,
      // Deliberately simple: the directory is institutional, not public.
      match: [/^\S+@\S+\.\S+$/, 'Invalid email address'],
    },

    // Students sign in with email + password (confirmed decision, PRD 23).
    passwordHash: { type: String, required: true, select: false },

    role: { type: String, required: true, enum: ALL_ROLES },

    // Students only.
    rollNumber: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: 40,
      default: null,
    },

    // Faculty only.
    employeeId: { type: String, trim: true, uppercase: true, maxlength: 40, default: null },

    departmentId: { type: Schema.Types.ObjectId, ref: 'Department', default: null },
    department: { type: String, trim: true, maxlength: 80, default: null },

    semester: { type: Number, min: 1, max: 8, default: null },
    section: { type: String, trim: true, uppercase: true, maxlength: 10, default: null },

    assignedSubjects: { type: [String], default: [] },

    isActive: { type: Boolean, default: true },

    /** Incremented to invalidate every issued refresh token for this user. */
    tokenVersion: { type: Number, default: 0, select: false },

    lastLoginAt: { type: Date, default: null },
    passwordChangedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.passwordHash
        delete ret.tokenVersion
        delete ret.__v
        return ret
      },
    },
  },
)

// Institutional identifiers are unique; students have no employeeId and
// staff have no rollNumber, so a partial unique index avoids false clashes.
userSchema.index(
  { rollNumber: 1 },
  { unique: true, partialFilterExpression: { rollNumber: { $type: 'string' } } },
)
userSchema.index(
  { employeeId: 1 },
  { unique: true, partialFilterExpression: { employeeId: { $type: 'string' } } },
)
userSchema.index({ role: 1, isActive: 1 })
userSchema.index({ departmentId: 1, semester: 1, section: 1 })

/** Shape returned to the client after login / session restore. */
userSchema.methods.toPublic = function toPublic() {
  return {
    id: this._id.toString(),
    name: this.name,
    email: this.email,
    role: this.role,
    rollNumber: this.rollNumber ?? null,
    employeeId: this.employeeId ?? null,
    department: this.department ?? null,
    departmentId: this.departmentId ? this.departmentId.toString() : null,
    semester: this.semester ?? null,
    section: this.section ?? null,
    // Staff only — meaningful on a faculty profile, an empty list for the
    // other two roles.
    assignedSubjects: this.assignedSubjects ?? [],
    isActive: this.isActive,
    lastLoginAt: this.lastLoginAt ?? null,
    createdAt: this.createdAt,
  }
}

export const User = model('User', userSchema)
export default User
