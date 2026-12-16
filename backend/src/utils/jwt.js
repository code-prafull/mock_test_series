import jwt from 'jsonwebtoken'
import { env } from '../config/env.js'
import { ApiError } from './ApiError.js'

/** Signs a short-lived access token (PRD 12 — short-lived access tokens). */
export function signAccessToken(payload) {
  return jwt.sign(payload, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_TTL,
    issuer: 'cse-exam-platform',
    audience: 'cse-exam-client',
  })
}

export function signRefreshToken(payload) {
  return jwt.sign(payload, env.JWT_REFRESH_SECRET, {
    expiresIn: env.JWT_REFRESH_TTL,
    issuer: 'cse-exam-platform',
    audience: 'cse-exam-client',
  })
}

function verify(token, secret) {
  try {
    return jwt.verify(token, secret, {
      issuer: 'cse-exam-platform',
      audience: 'cse-exam-client',
    })
  } catch (error) {
    if (error.name === 'TokenExpiredError') {
      throw ApiError.unauthorized('Session expired. Please sign in again.', 'TOKEN_EXPIRED')
    }
    throw ApiError.unauthorized('Invalid session. Please sign in again.', 'TOKEN_INVALID')
  }
}

export const verifyAccessToken = (token) => verify(token, env.JWT_ACCESS_SECRET)
export const verifyRefreshToken = (token) => verify(token, env.JWT_REFRESH_SECRET)

/**
 * Cookie options. HTTP-only + SameSite so an XSS or a cross-site request
 * cannot replay the token (PRD 8.1 / 12).
 * Secure is only enabled in production so local HTTP development still works.
 */
export function authCookieOptions(maxAgeMs) {
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    sameSite: env.NODE_ENV === 'production' ? 'strict' : 'lax',
    path: '/',
    maxAge: maxAgeMs,
  }
}

export const ACCESS_COOKIE = 'cse_access'
export const REFRESH_COOKIE = 'cse_refresh'

export function ttlToMs(ttl) {
  const match = /^(\d+)([smhd])$/.exec(String(ttl))
  if (!match) return 15 * 60 * 1000
  const value = Number(match[1])
  const unit = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 }[match[2]]
  return value * unit
}
