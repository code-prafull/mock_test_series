import { z } from 'zod'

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

export const listFacultySchema = z.object({
  q: z.string().trim().max(80).optional(),
  isActive: z.enum(['true', 'false']).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
})

export const resetPasswordSchema = z.object({ password })
