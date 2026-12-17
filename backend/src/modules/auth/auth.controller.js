import { ok, created } from '../../shared/response.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import {
  ACCESS_COOKIE,
  REFRESH_COOKIE,
  authCookieOptions,
} from '../../utils/jwt.js'
import * as authService from './auth.service.js'

/**
 * POST /auth/register — open self-registration.
 * The service hard-codes the STUDENT role, so `role` in the payload is
 * ignored. Issues a session immediately so the new student lands straight
 * in their dashboard.
 */
export const register = asyncHandler(async (req, res) => {
  const { user, tokens } = await authService.register(req.body, req)
  setAuthCookies(res, tokens)

  return created(
    res,
    { user: user.toPublic(), accessToken: tokens.accessToken },
    'Account created successfully',
  )
})

/** Sets both auth cookies (HTTP-only, PRD 8.1). */
function setAuthCookies(res, tokens) {
  res.cookie(ACCESS_COOKIE, tokens.accessToken, authCookieOptions(authService.cookieMaxAge.access))
  res.cookie(
    REFRESH_COOKIE,
    tokens.refreshToken,
    authCookieOptions(authService.cookieMaxAge.refresh),
  )
}

function clearAuthCookies(res) {
  res.clearCookie(ACCESS_COOKIE, { path: '/' })
  res.clearCookie(REFRESH_COOKIE, { path: '/' })
}

/**
 * POST /auth/login
 * Returns the profile plus a bearer token: cookies are the primary
 * mechanism, the token is a fallback for non-browser clients.
 */
export const login = asyncHandler(async (req, res) => {
  const { user, tokens } = await authService.login(req.body, req)
  setAuthCookies(res, tokens)

  return ok(
    res,
    { user: user.toPublic(), accessToken: tokens.accessToken },
    'Signed in successfully',
  )
})

export const me = asyncHandler(async (req, res) => {
  const user = await authService.getMe(req.auth.userId)
  return ok(res, user)
})

export const refresh = asyncHandler(async (req, res) => {
  const presented = req.cookies?.[REFRESH_COOKIE]
  const { user, tokens } = await authService.refresh(presented, req)
  setAuthCookies(res, tokens)
  return ok(res, { user: user.toPublic(), accessToken: tokens.accessToken }, 'Session refreshed')
})

export const logout = asyncHandler(async (req, res) => {
  await authService.logout(req.auth, req)
  clearAuthCookies(res)
  return ok(res, null, 'Signed out')
})

export const forgotPassword = asyncHandler(async (req, res) => {
  await authService.requestPasswordReset(req.body.email, req)
  // Identical response whether or not the address exists (PRD 12).
  return ok(res, null, 'If that address is registered, reset instructions are on the way')
})

export const resetPassword = asyncHandler(async (req, res) => {
  await authService.resetPassword(req.body)
  return ok(res, null, 'Password updated')
})

/** PATCH /auth/me — the signed-in user edits their own display name. */
export const updateProfile = asyncHandler(async (req, res) => {
  const user = await authService.updateProfile(req.auth.userId, req.body, req)
  return ok(res, user, 'Profile updated')
})

/**
 * POST /auth/change-password
 *
 * Changing the password bumps `tokenVersion`, which revokes *every*
 * outstanding token — including this request's own. Fresh tokens are
 * therefore issued back and re-set as cookies, or the person who just
 * changed their password would be signed out of the session they used to
 * change it.
 */
export const changePassword = asyncHandler(async (req, res) => {
  const tokens = await authService.changePassword(req.auth.userId, req.body, req)
  setAuthCookies(res, tokens)
  return ok(res, { accessToken: tokens.accessToken }, 'Password updated')
})
