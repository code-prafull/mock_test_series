import { ROLES } from '../users/roles.js'
import * as accounts from '../users/user.service.js'
import { recordAudit } from '../audit/audit.service.js'

/** Student management (PRD 8.3) — all operations are HOD-scoped. */

export async function list(query) {
  return accounts.listAccounts(ROLES.STUDENT, query)
}

export function get(id) {
  return accounts.getAccount(ROLES.STUDENT, id)
}

export async function create(payload, actor, req) {
  const user = await accounts.createAccount(ROLES.STUDENT, payload)
  await recordAudit({
    actorId: actor.userId,
    actorRole: actor.role,
    action: 'STUDENT_CREATED',
    targetType: 'user',
    targetId: user._id,
    metadata: { email: user.email, rollNumber: user.rollNumber },
    req,
  })
  return user
}

export async function update(id, patch, actor, req) {
  const user = await accounts.updateAccount(ROLES.STUDENT, id, patch)
  await recordAudit({
    actorId: actor.userId,
    actorRole: actor.role,
    action: 'STUDENT_UPDATED',
    targetType: 'user',
    targetId: user._id,
    metadata: { fields: Object.keys(patch) },
    req,
  })
  return user
}

export async function remove(id, actor, req) {
  const user = await accounts.deactivateAccount(ROLES.STUDENT, id)
  await recordAudit({
    actorId: actor.userId,
    actorRole: actor.role,
    action: 'STUDENT_DEACTIVATED',
    targetType: 'user',
    targetId: user._id,
    req,
  })
  return user
}

export async function resetPassword(id, password, actor, req) {
  const user = await accounts.resetAccountPassword(ROLES.STUDENT, id, password)
  await recordAudit({
    actorId: actor.userId,
    actorRole: actor.role,
    action: 'STUDENT_PASSWORD_RESET',
    targetType: 'user',
    targetId: user._id,
    req,
  })
  return user
}
