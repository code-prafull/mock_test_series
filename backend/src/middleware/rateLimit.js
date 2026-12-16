import rateLimit from 'express-rate-limit'
import { isTest } from '../config/env.js'

/**
 * Shared rate-limit factory (PRD 12 — rate limiting).
 * Skipped in tests so suites are not throttled.
 */
export function createLimiter({ windowMs, max, message = 'Too many requests. Please slow down.' }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    skip: () => isTest,
    message: { success: false, message, code: 'RATE_LIMITED', details: null },
  })
}

/** General API limiter. */
export const apiLimiter = createLimiter({ windowMs: 60_000, max: 300 })

/**
 * Login limiter — stricter, and shared across all accounts so credential
 * stuffing cannot spray one password across many emails.
 */
export const loginLimiter = createLimiter({
  windowMs: 15 * 60_000,
  max: 20,
  message: 'Too many sign-in attempts. Try again in 15 minutes.',
})
