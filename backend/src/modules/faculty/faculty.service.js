import { ROLES } from '../users/roles.js'
import * as accounts from '../users/user.service.js'
import { recordAudit } from '../audit/audit.service.js'

/** Faculty management (PRD 8.4) — HOD scoped. */

export async function list(query) {
  return accounts.listAccounts(ROLES.FACULTY, query)
}

export function get(id) {
  return accounts.getAccount(ROLES.FACULTY, id)
}

export async function create(payload, actor, req) {
  const user = await accounts.createAccount(ROLES.FACULTY, payload)
  await recordAudit({
    actorId: actor.userId,
    actorRole: actor.role,
    action: 'FACULTY_CREATED',
    targetType: 'user',
    targetId: user._id,
    metadata: { email: user.email, employeeId: user.employeeId },
    req,
  })
  return user
}

export async function update(id, patch, actor, req) {
  const user = await accounts.updateAccount(ROLES.FACULTY, id, patch)
  await recordAudit({
    actorId: actor.userId,
    actorRole: actor.role,
    action: 'FACULTY_UPDATED',
    targetType: 'user',
    targetId: user._id,
    metadata: { fields: Object.keys(patch) },
    req,
  })
  return user
}

export async function remove(id, actor, req) {
  const user = await accounts.deactivateAccount(ROLES.FACULTY, id)
  await recordAudit({
    actorId: actor.userId,
    actorRole: actor.role,
    action: 'FACULTY_DEACTIVATED',
    targetType: 'user',
    targetId: user._id,
    req,
  })
  return user
}

export async function resetPassword(id, password, actor, req) {
  const user = await accounts.resetAccountPassword(ROLES.FACULTY, id, password)
  await recordAudit({
    actorId: actor.userId,
    actorRole: actor.role,
    action: 'FACULTY_PASSWORD_RESET',
    targetType: 'user',
    targetId: user._id,
    req,
  })
  return user
}
