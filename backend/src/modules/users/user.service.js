import { User } from './user.model.js'
import { ROLES } from './roles.js'
import { ApiError } from '../../utils/ApiError.js'
import { hashPassword } from '../../utils/password.js'
import { escapeRegex, parsePagination } from '../../utils/pagination.js'

/**
 * Account operations shared by the student and faculty modules.
 * Everything here is role-scoped: `role` is always passed in explicitly so
 * a HOD can never accidentally create a second HOD through these paths.
 */

const SORT = { createdAt: -1 }

function buildFilter({ role, q, isActive, semester, section, department }) {
  const filter = { role }

  if (q) {
    const pattern = new RegExp(escapeRegex(q), 'i')
    filter.$or = [{ name: pattern }, { email: pattern }]
    if (role === ROLES.STUDENT) filter.$or.push({ rollNumber: pattern })
    if (role === ROLES.FACULTY) filter.$or.push({ employeeId: pattern })
  }

  if (isActive !== undefined) filter.isActive = isActive
  if (semester !== undefined) filter.semester = semester
  if (section) filter.section = section
  if (department) filter.department = department

  return filter
}

export async function listAccounts(role, query = {}) {
  const { page, limit, skip } = parsePagination(query)
  const filter = buildFilter({
    role,
    q: query.q,
    isActive: query.isActive === undefined ? undefined : query.isActive === 'true',
    semester: query.semester,
    section: query.section,
    department: query.department,
  })

  const [items, total] = await Promise.all([
    User.find(filter).sort(SORT).skip(skip).limit(limit).lean(),
    User.countDocuments(filter),
  ])

  return {
    items: items.map((doc) => ({ id: doc._id.toString(), ...doc, _id: undefined, __v: undefined })),
    total,
    page,
    limit,
  }
}

export async function getAccount(role, id) {
  const user = await User.findOne({ _id: id, role })
  if (!user) throw ApiError.notFound('Account not found')
  return user
}

export async function createAccount(role, payload) {
  // Only match the identifier the payload actually carries: faculty have no
  // rollNumber, and `rollNumber: null` matches every staff account.
  const conditions = [{ email: payload.email }]
  if (payload.rollNumber) conditions.push({ rollNumber: payload.rollNumber })

  const duplicate = await User.findOne({ $or: conditions }).lean()

  if (duplicate) {
    const field = duplicate.email === payload.email ? 'email' : 'roll number'
    throw ApiError.conflict(`An account with that ${field} already exists`, 'DUPLICATE_ACCOUNT')
  }

  const user = await User.create({
    ...payload,
    role,
    passwordHash: await hashPassword(payload.password),
  })

  return user
}

export async function updateAccount(role, id, patch) {
  const user = await getAccount(role, id)

  // Never allow a PATCH to silently change identity-critical fields.
  const { password: _ignored, ...safe } = patch
  Object.assign(user, safe)

  try {
    await user.save()
  } catch (error) {
    if (error?.code === 11000) {
      throw ApiError.conflict('Another account already uses that email or roll number')
    }
    throw error
  }

  return user
}

export async function resetAccountPassword(role, id, newPassword) {
  const user = await getAccount(role, id)
  user.passwordHash = await hashPassword(newPassword)
  user.passwordChangedAt = new Date()
  user.tokenVersion = (user.tokenVersion ?? 0) + 1 // revoke open sessions
  await user.save()
  return user
}

/**
 * Deactivate rather than delete (PRD 8.3 "delete or deactivate"):
 * historical attempts and results reference the user id, so hard deletion
 * would destroy examination records.
 */
export async function deactivateAccount(role, id) {
  const user = await getAccount(role, id)
  user.isActive = false
  user.tokenVersion = (user.tokenVersion ?? 0) + 1
  await user.save()
  return user
}
