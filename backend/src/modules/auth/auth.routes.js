import { Router } from 'express'
import * as controller from './auth.controller.js'
import { validate } from '../../middleware/validate.js'
import { authenticate } from '../../middleware/authenticate.js'
import { loginLimiter } from '../../middleware/rateLimit.js'
import {
  loginSchema,
  registerSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  updateProfileSchema,
} from './auth.validator.js'

const router = Router()

// PRD 11 — Authentication endpoints
router.post('/login', loginLimiter, validate(loginSchema), controller.login)
router.post('/register', loginLimiter, validate(registerSchema), controller.register)
router.post('/refresh', controller.refresh)
router.post('/logout', authenticate, controller.logout)
router.get('/me', authenticate, controller.me)

// Self-service: both scoped to whoever is signed in — there is no id in
// either path, so neither can be pointed at another account.
router.patch('/me', authenticate, validate(updateProfileSchema), controller.updateProfile)
router.post(
  '/change-password',
  authenticate,
  validate(changePasswordSchema),
  controller.changePassword,
)

router.post('/forgot-password', loginLimiter, validate(forgotPasswordSchema), controller.forgotPassword)
router.post('/reset-password', loginLimiter, validate(resetPasswordSchema), controller.resetPassword)

export default router
