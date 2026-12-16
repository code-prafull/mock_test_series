import { z } from 'zod'

/** PRD 23: students and staff both sign in with email + password. */
export const loginSchema = z.object({
  email: z
    .string()
    .min(1, 'Email is required')
    .trim()
    .toLowerCase()
    .email('Enter a valid institutional email'),
  password: z.string().min(1, 'Password is required').max(128, 'Password is too long'),
})

export const forgotPasswordSchema = z.object({
  email: z.string().trim().toLowerCase().email('Enter a valid email'),
})

/**
 * Open self-registration. Note there is NO `role` field: the backend
 * hard-codes STUDENT, and Zod strips anything extra a client sends.
 */
export const registerSchema = z
  .object({
    name: z.string().trim().min(2, 'Name is too short').max(120),
    email: z.string().trim().toLowerCase().email('Enter a valid institutional email'),
    password: z
      .string()
      .min(10, 'Password must be at least 10 characters')
      .max(128, 'Password is too long'),
    confirmPassword: z.string(),
    rollNumber: z
      .string()
      .trim()
      .toUpperCase()
      .min(3, 'Roll number is too short')
      .max(40, 'Roll number is too long'),
    semester: z.coerce
      .number({ message: 'Select your semester' })
      .int()
      .min(1, 'Select your semester')
      .max(8, 'Semester must be between 1 and 8'),
    section: z.string().trim().toUpperCase().min(1, 'Section is required').max(10),
    department: z.string().trim().max(80).optional(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  })
