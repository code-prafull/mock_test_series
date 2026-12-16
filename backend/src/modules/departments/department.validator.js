import { z } from 'zod'

const semester = z.coerce.number().int().min(1).max(8)
const section = z.string().trim().toUpperCase().min(1).max(10)

/** POST /departments — HOD only. */
export const createDepartmentSchema = z.object({
  name: z.string().trim().min(2).max(80),
  code: z.string().trim().toUpperCase().min(2).max(20),
  description: z.string().trim().max(500).optional(),
  semesters: z.array(semester).min(1).max(8).optional(),
  sections: z.array(section).min(1).max(20).optional(),
})

/** PATCH /departments/:id — HOD only, all fields optional. */
export const updateDepartmentSchema = z
  .object({
    name: z.string().trim().min(2).max(80).optional(),
    code: z.string().trim().toUpperCase().min(2).max(20).optional(),
    description: z.string().trim().max(500).optional(),
    semesters: z.array(semester).min(1).max(8).optional(),
    sections: z.array(section).min(1).max(20).optional(),
    isActive: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'Provide at least one field to update' })

export const listDepartmentsSchema = z.object({
  q: z.string().trim().max(80).optional(),
  isActive: z.enum(['true', 'false']).optional(),
})
