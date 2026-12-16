import { Department } from './department.model.js'
import { ApiError } from '../../utils/ApiError.js'
import { escapeRegex } from '../../utils/pagination.js'
import { recordAudit } from '../audit/audit.service.js'

/** Department management (PRD 8.5). */

export async function list(query = {}) {
  const filter = {}
  if (query.q) filter.name = new RegExp(escapeRegex(query.q), 'i')
  if (query.isActive !== undefined) filter.isActive = query.isActive === 'true'
  return Department.find(filter).sort({ name: 1 }).lean()
}

export async function get(id) {
  const dept = await Department.findById(id).lean()
  if (!dept) throw ApiError.notFound('Department not found')
  return dept
}

export async function create(payload, actor, req) {
  const exists = await Department.findOne({ $or: [{ code: payload.code }, { name: payload.name }] })
  if (exists) {
    throw ApiError.conflict('A department with that name or code already exists')
  }

  const dept = await Department.create(payload)
  await recordAudit({
    actorId: actor.userId,
    actorRole: actor.role,
    action: 'DEPARTMENT_CREATED',
    targetType: 'department',
    targetId: dept._id,
    metadata: { code: dept.code },
    req,
  })
  return dept
}

export async function update(id, patch, actor, req) {
  const dept = await Department.findById(id)
  if (!dept) throw ApiError.notFound('Department not found')

  Object.assign(dept, patch)

  try {
    await dept.save()
  } catch (error) {
    if (error?.code === 11000) throw ApiError.conflict('Another department already uses that code')
    throw error
  }

  await recordAudit({
    actorId: actor.userId,
    actorRole: actor.role,
    action: 'DEPARTMENT_UPDATED',
    targetType: 'department',
    targetId: dept._id,
    metadata: { fields: Object.keys(patch) },
    req,
  })
  return dept
}

/**
 * Deactivate rather than delete: students and exams reference the
 * department, and examination history must survive (PRD 10.10).
 */
export async function remove(id, actor, req) {
  const dept = await Department.findById(id)
  if (!dept) throw ApiError.notFound('Department not found')

  dept.isActive = false
  await dept.save()

  await recordAudit({
    actorId: actor.userId,
    actorRole: actor.role,
    action: 'DEPARTMENT_DEACTIVATED',
    targetType: 'department',
    targetId: dept._id,
    req,
  })
  return dept
}
