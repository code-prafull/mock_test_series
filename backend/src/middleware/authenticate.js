import { verifyAccessToken, ACCESS_COOKIE } from '../utils/jwt.js'
import { ApiError } from '../utils/ApiError.js'
import { asyncHandler } from '../utils/asyncHandler.js'
import { env } from '../config/env.js'

/** Reads the bearer token from the Authorization header or the auth cookie. */
function extractToken(req) {
  const header = req.headers.authorization
  if (header?.startsWith('Bearer ')) return header.slice(7)
  return req.cookies?.[ACCESS_COOKIE] ?? null
}

/**
 * Authenticates every protected request.
 * The payload is `{ sub, role, tokenVersion }` — `sub` is the user id.
 */
export const authenticate = asyncHandler(async (req, _res, next) => {
  const token = extractToken(req)
  if (!token) throw ApiError.unauthorized('Authentication required')

  const payload = verifyAccessToken(token)
  req.auth = {
    userId: payload.sub,
    role: payload.role,
    tokenVersion: payload.tokenVersion,
  }
  next()
})

/**
 * Role-based authorisation (PRD 4).
 *   router.get('/students', authenticate, authorize(ROLES.HOD), handler)
 */
export function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.auth) return next(ApiError.unauthorized())
    if (!allowedRoles.includes(req.auth.role)) {
      return next(ApiError.forbidden('Your account cannot perform this action'))
    }
    return next()
  }
}

/** CORS allowlist (PRD 12 — CORS allowlist, never `*` with credentials). */
export const corsOptions = {
  origin(origin, callback) {
    // Same-origin tools (curl, server-to-server) send no Origin header.
    if (!origin) return callback(null, true)
    const allowed = env.FRONTEND_ORIGIN.split(',').map((o) => o.trim())
    if (allowed.includes(origin)) return callback(null, true)
    return callback(new ApiError(403, 'Origin not allowed', 'CORS_ORIGIN'))
  },
  credentials: true, // required for HTTP-only cookies
  methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
  maxAge: 600,
}
