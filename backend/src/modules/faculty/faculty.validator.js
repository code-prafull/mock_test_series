import { z } from 'zod'
import { blankToUndefined } from '../../utils/pagination.js'

const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password is too long')

const name = z.string().trim().min(2, 'Name is too short').max(120)
const email = z.email('Enter a valid email address').trim().toLowerCase()

/** POST /faculty — HOD creates a faculty account (PRD 8.4). */
export const createFacultySchema = z.object({
  name,
  email,
  password,
  employeeId: z.string().trim().toUpperCase().min(3).max(40),
  department: z.string().trim().max(80).optional(),
  assignedSubjects: z.array(z.string().trim().max(80)).max(20).optional(),
})

export const updateFacultySchema = z
  .object({
    name: name.optional(),
    email: email.optional(),
    employeeId: z.string().trim().toUpperCase().min(3).max(40).optional(),
    department: z.string().trim().max(80).optional(),
    assignedSubjects: z.array(z.string().trim().max(80)).max(20).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one field to update',
  })

/**
 * GET /faculty — search, filter, paginate.
 *
 * Blank values become `undefined` before coercion, the same way the
 * student list does: `?isActive=` must read as "no filter", not as a value
 * outside the enum.
 */
export const listFacultySchema = z.object({
  q: z.preprocess(blankToUndefined, z.string().trim().max(80).optional()),
  isActive: z.preprocess(blankToUndefined, z.enum(['true', 'false']).optional()),
  page: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).optional()),
  limit: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(100).optional()),
})

export const resetPasswordSchema = z.object({ password })
