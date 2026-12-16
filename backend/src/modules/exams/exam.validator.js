import { z } from 'zod'

const assignedGroup = z.object({
  semester: z.coerce.number().int().min(1).max(8),
  section: z.string().trim().toUpperCase().min(1).max(10),
})

/**
 * Shared shape for create and update.
 * Unknown keys are stripped, so a client cannot set `status`, `createdBy`
 * or `publishedAt` directly — those only move through the lifecycle API.
 */
const examFields = {
  title: z.string().trim().min(3, 'Title is too short').max(160),
  description: z.string().trim().max(1000).optional(),
  instructions: z.string().trim().max(4000).optional(),

  duration: z.coerce.number().int().min(1, 'Duration must be at least 1 minute').max(600),

  startTime: z.coerce.date(),
  endTime: z.coerce.date(),

  totalMarks: z.coerce.number().min(1, 'Total marks must be at least 1').max(10_000),
  passingMarks: z.coerce.number().min(0).max(10_000),

  negativeMarkingEnabled: z.boolean().optional(),
  negativeMarks: z.coerce.number().min(0).max(100).optional(),

  assignedGroups: z.array(assignedGroup).min(1, 'Assign at least one semester/section'),
  facultyIds: z.array(z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid faculty id')).max(50).optional(),

  questionOrder: z.enum(['SEQUENTIAL', 'RANDOM']).optional(),
  optionOrder: z.enum(['SEQUENTIAL', 'RANDOM']).optional(),
  resultVisibility: z.enum(['IMMEDIATE', 'CONTROLLED']).optional(),
}

const examObject = z.object(examFields)

export const createExamSchema = examObject
  .refine((v) => v.endTime > v.startTime, {
    message: 'End time must be after the start time',
    path: ['endTime'],
  })
  .refine((v) => v.passingMarks <= v.totalMarks, {
    message: 'Passing marks cannot exceed total marks',
    path: ['passingMarks'],
  })
  .refine((v) => !v.negativeMarkingEnabled || v.negativeMarks > 0, {
    message: 'Enter the penalty per wrong answer',
    path: ['negativeMarks'],
  })

export const updateExamSchema = examObject
  .partial()
  .refine((v) => Object.keys(v).length > 0, { message: 'Provide at least one field to update' })
  .refine((v) => v.endTime === undefined || v.startTime === undefined || v.endTime > v.startTime, {
    message: 'End time must be after the start time',
    path: ['endTime'],
  })

export const listExamsSchema = z.object({
  status: z.enum(['DRAFT', 'SCHEDULED', 'LIVE', 'PAUSED', 'COMPLETED', 'CANCELLED', 'RESULTS_PUBLISHED']).optional(),
  q: z.string().trim().max(120).optional(),
  semester: z.coerce.number().int().min(1).max(8).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
})

/** POST /exams/:id/terminate — needs a reason for the audit trail. */
export const terminateSchema = z.object({
  reason: z.string().trim().min(3, 'Give a reason').max(500),
})

/** GET /exams/:id/monitoring — invigilator filters (PRD 8.11). */
export const monitoringSchema = z.object({
  status: z
    .enum(['IN_PROGRESS', 'SUBMITTED', 'EXPIRED', 'EVALUATION_PENDING', 'EVALUATED', 'NOT_STARTED'])
    .optional(),
  // Query strings arrive as text; the service compares booleans.
  online: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  q: z.string().trim().max(120).optional(),
})
