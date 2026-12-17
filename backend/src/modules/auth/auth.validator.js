import { z } from 'zod'

/**
 * POST /auth/register — open self-registration.
 *
 * Safety rails (these cannot be changed by the client):
 *  - the role is NOT accepted here; Zod strips unknown keys, and the
 *    service hard-codes ROLES.STUDENT, so a request containing
 *    `"role": "HOD"` is silently discarded (PRD 12 — role escalation);
 *  - password strength matches reset-password (10 chars);
 *  - semester/section are collected so the HOD can still assign the
 *    student to examinations.
 */
export const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name is too short').max(120),
  email: z.email('Enter a valid email address').trim().toLowerCase(),
  password: z
    .string()
    .min(10, 'Password must be at least 10 characters')
    .max(128, 'Password is too long'),
  rollNumber: z.string().trim().toUpperCase().min(3).max(40),
  department: z.string().trim().max(80).optional(),
  semester: z.coerce.number().int().min(1).max(8),
  section: z.string().trim().toUpperCase().max(10),
})

/** POST /auth/login — email + password for all three roles (PRD 23). */
export const loginSchema = z.object({
  email: z.email('Enter a valid email address').trim().toLowerCase(),
  password: z.string().min(1, 'Password is required').max(128, 'Password is too long'),
})

/** POST /auth/forgot-password */
export const forgotPasswordSchema = z.object({
  email: z.email('Enter a valid email address').trim().toLowerCase(),
})

/**
 * POST /auth/reset-password
 * Minimum 10 characters keeps us ahead of common credential-stuffing lists.
 */
export const resetPasswordSchema = z.object({
  token: z.string().min(20, 'Invalid reset token').max(512),
  password: z
    .string()
    .min(10, 'Password must be at least 10 characters')
    .max(128, 'Password is too long'),
})

/**
 * POST /auth/change-password
 *
 * `newPassword` must differ from the current one: allowing a user to
 * "change" a password to the value it already has reads as success while
 * changing nothing, which is worse than an error.
 */
export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required').max(128),
    newPassword: z.string().min(10, 'Password must be at least 10 characters').max(128),
  })
  .refine((value) => value.newPassword !== value.currentPassword, {
    message: 'New password must be different from the current one',
    path: ['newPassword'],
  })

/**
 * PATCH /auth/me — self-service name edit.
 *
 * `name` is the only field accepted; `email` and every academic field are
 * stripped here so the service never sees them. Rejected entirely when
 * empty so a request that changes nothing is a 400, not a silent no-op
 * reported as a successful edit.
 */
export const updateProfileSchema = z
  .object({
    name: z.string().trim().min(2, 'Name is too short').max(120),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Provide at least one field to update',
  })
