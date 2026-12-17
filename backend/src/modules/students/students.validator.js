import { z } from 'zod'
import { blankToUndefined } from '../../utils/pagination.js'

const password = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password is too long')

const name = z.string().trim().min(2, 'Name is too short').max(120)
const email = z.email('Enter a valid email address').trim().toLowerCase()

const semester = z.coerce.number().int().min(1).max(8)
const section = z.string().trim().toUpperCase().max(10)

/** POST /students — HOD creates a student account (PRD 8.3). */
export const createStudentSchema = z.object({
  name,
  email,
  password,
  rollNumber: z.string().trim().toUpperCase().min(3).max(40),
  department: z.string().trim().max(80).optional(),
  semester,
  section,
})

/** PATCH /students/:id — all fields optional, but at least one supplied. */
export const updateStudentSchema = z
  .object({
    name: name.optional(),
    email: email.optional(),
    rollNumber: z.string().trim().toUpperCase().min(3).max(40).optional(),
    department: z.string().trim().max(80).optional(),
    semester: semester.optional(),
    section: section.optional(),
    isActive: z.boolean().optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one field to update',
  })

/**
 * GET /students — search, filter, paginate.
 *
 * Every optional field runs through `blankToUndefined`: a filter UI holds
 * `''` for "no filter", and coercing that to `0` would fail `min(1)` on a
 * request that never asked for anything.
 */
export const listStudentsSchema = z.object({
  q: z.preprocess(blankToUndefined, z.string().trim().max(80).optional()),
  semester: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(8).optional()),
  section: z.preprocess(blankToUndefined, section.optional()),
  department: z.preprocess(blankToUndefined, z.string().trim().max(80).optional()),
  isActive: z.preprocess(blankToUndefined, z.enum(['true', 'false']).optional()),
  page: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).optional()),
  limit: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).max(100).optional()),
})

export const resetPasswordSchema = z.object({ password })
