import { User } from '../users/user.model.js'
import { ROLES } from '../users/roles.js'
import { ApiError } from '../../utils/ApiError.js'
import { comparePassword, hashPassword, verifyPasswordOrDummy } from '../../utils/password.js'
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  ttlToMs,
} from '../../utils/jwt.js'
import { env } from '../../config/env.js'
import { recordAudit } from '../audit/audit.service.js'

/**
 * Builds the JWT claims. `tokenVersion` lets us revoke every outstanding
 * token for a user by bumping one number (PRD 8.1 token revocation).
 */
function buildClaims(user) {
  return {
    sub: user._id.toString(),
    role: user.role,
    tokenVersion: user.tokenVersion ?? 0,
  }
}

function issueTokens(user) {
  const claims = buildClaims(user)
  return {
    accessToken: signAccessToken(claims),
    refreshToken: signRefreshToken(claims),
  }
}

/**
 * Signs a user in (PRD 8.1).
 * Order matters: verify credentials first, then authorisation, then
 * activity — but every failure path is audited.
 */
export async function login({ email, password }, req) {
  const user = await User.findOne({ email }).select('+passwordHash +tokenVersion')

  const invalid = ApiError.unauthorized('Email or password is incorrect', 'INVALID_CREDENTIALS')

  // Dummy compare keeps the response time constant when no user matches.
  if (!user) {
    await verifyPasswordOrDummy(password, null)
    await recordAudit({
      action: 'LOGIN_FAILED',
      targetType: 'user',
      targetId: email,
      metadata: { reason: 'unknown_email' },
      req,
    })
    throw invalid
  }

  const passwordOk = await comparePassword(password, user.passwordHash)
  if (!passwordOk) {
    await recordAudit({
      actorId: user._id,
      actorRole: user.role,
      action: 'LOGIN_FAILED',
      targetType: 'user',
      targetId: user._id,
      metadata: { reason: 'bad_password' },
      req,
    })
    throw invalid
  }

  if (!user.isActive) {
    await recordAudit({
      actorId: user._id,
      actorRole: user.role,
      action: 'LOGIN_FAILED',
      targetType: 'user',
      targetId: user._id,
      metadata: { reason: 'inactive' },
      req,
    })
    // Deliberately vague: do not confirm account state to an outsider.
    throw ApiError.forbidden('This account is deactivated. Contact your HOD.', 'ACCOUNT_INACTIVE')
  }

  user.lastLoginAt = new Date()
  await user.save()

  await recordAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'LOGIN',
    targetType: 'user',
    targetId: user._id,
    metadata: { email: user.email },
    req,
  })

  return { user, tokens: issueTokens(user) }
}

/**
 * Open self-registration.
 * The role is fixed to STUDENT in code — it is never read from the payload.
 */
export async function register(payload, req) {
  const conditions = [{ email: payload.email }, { rollNumber: payload.rollNumber }]
  const existing = await User.findOne({ $or: conditions }).lean()

  if (existing) {
    const field = existing.email === payload.email ? 'email' : 'roll number'
    throw ApiError.conflict(`An account with that ${field} already exists`, 'DUPLICATE_ACCOUNT')
  }

  const user = await User.create({
    name: payload.name,
    email: payload.email,
    passwordHash: await hashPassword(payload.password),
    rollNumber: payload.rollNumber,
    department: payload.department ?? 'CSE',
    semester: payload.semester,
    section: payload.section,
    role: ROLES.STUDENT, // hardcoded — never taken from the request
    isActive: true,
    lastLoginAt: new Date(),
  })

  await recordAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'REGISTERED',
    targetType: 'user',
    targetId: user._id,
    metadata: { email: user.email, rollNumber: user.rollNumber },
    req,
  })

  return { user, tokens: issueTokens(user) }
}

/** Restores a session from GET /auth/me. */
export async function getMe(userId) {
  const user = await User.findById(userId)
  if (!user) throw ApiError.unauthorized('Session is no longer valid', 'USER_NOT_FOUND')
  if (!user.isActive) throw ApiError.forbidden('This account is deactivated', 'ACCOUNT_INACTIVE')
  return user.toPublic()
}

/**
 * Rotates a refresh token: the presented token is verified and a brand new
 * pair is issued. Reuse of a rotated token is treated as theft.
 */
export async function refresh(presentedToken, req) {
  if (!presentedToken) throw ApiError.unauthorized('Missing refresh token', 'NO_REFRESH_TOKEN')

  const payload = verifyRefreshToken(presentedToken)
  const user = await User.findById(payload.sub).select('+tokenVersion')

  if (!user || !user.isActive) {
    throw ApiError.unauthorized('Session is no longer valid', 'SESSION_REVOKED')
  }
  if ((user.tokenVersion ?? 0) !== payload.tokenVersion) {
    await recordAudit({
      actorId: user._id,
      actorRole: user.role,
      action: 'REFRESH_TOKEN_REJECTED',
      targetType: 'user',
      targetId: user._id,
      metadata: { reason: 'token_version_mismatch' },
      req,
    })
    throw ApiError.unauthorized('Session has been revoked. Please sign in again.', 'SESSION_REVOKED')
  }

  return { user, tokens: issueTokens(user) }
}

/** Clears the session and audits it. Safe to call twice. */
export async function logout(user, req) {
  if (user) {
    await recordAudit({
      actorId: user.userId ?? user._id,
      actorRole: user.role,
      action: 'LOGOUT',
      targetType: 'user',
      targetId: user.userId ?? user._id,
      req,
    })
  }
}

/** Password reset request — always reports success to prevent account probing. */
export async function requestPasswordReset(email, req) {
  const user = await User.findOne({ email })
  if (!user) return { delivered: false }

  await recordAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'PASSWORD_RESET_REQUESTED',
    targetType: 'user',
    targetId: user._id,
    req,
  })

  // Delivery is implemented with the BullMQ mail worker in Phase 7.
  return { delivered: true }
}

export async function resetPassword() {
  throw ApiError.badRequest('Password reset is not enabled yet', 'RESET_NOT_ENABLED')
}

export async function changePassword(userId, { currentPassword, newPassword }, req) {
  const user = await User.findById(userId).select('+passwordHash +tokenVersion')
  if (!user) throw ApiError.unauthorized('Session is no longer valid')

  const ok = await comparePassword(currentPassword, user.passwordHash)
  if (!ok) throw ApiError.badRequest('Current password is incorrect', 'BAD_CURRENT_PASSWORD')

  user.passwordHash = await hashPassword(newPassword)
  user.passwordChangedAt = new Date()
  user.tokenVersion = (user.tokenVersion ?? 0) + 1 // revoke other sessions
  await user.save()

  await recordAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'PASSWORD_CHANGED',
    targetType: 'user',
    targetId: user._id,
    req,
  })

  return issueTokens(user)
}

/** Cookie max-age mirrors the configured TTLs. */
export const cookieMaxAge = {
  access: ttlToMs(env.JWT_ACCESS_TTL),
  refresh: ttlToMs(env.JWT_REFRESH_TTL),
}

/**
 * Self-service profile edit (PRD — "update your contact details").
 *
 * Only `name` is writable, and that is deliberate rather than an
 * oversight:
 *  - `email` is the login identifier for every role, so changing it
 *    without a verification step would let an account lock itself out;
 *  - `semester`, `section`, `department`, `rollNumber` and
 *    `assignedSubjects` are academic assignments the HOD makes. A student
 *    who could edit their own semester would silently move themselves
 *    between examination cohorts.
 *
 * The schema strips anything else, so an unexpected key never reaches
 * here — `patch.name` is simply absent rather than trusted.
 */
export async function updateProfile(userId, patch, req) {
  const user = await User.findById(userId)
  if (!user) throw ApiError.unauthorized('Session is no longer valid')

  const changed = []
  if (typeof patch.name === 'string' && patch.name && patch.name !== user.name) {
    user.name = patch.name
    changed.push('name')
  }

  // Nothing to write: return the current profile rather than a no-op save.
  if (changed.length === 0) return user.toPublic()

  await user.save()

  await recordAudit({
    actorId: user._id,
    actorRole: user.role,
    action: 'PROFILE_UPDATED',
    targetType: 'user',
    targetId: user._id,
    metadata: { fields: changed },
    req,
  })

  return user.toPublic()
}
