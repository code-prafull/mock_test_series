import { Router } from 'express'
import * as controller from './students.controller.js'
import { validate } from '../../middleware/validate.js'
import { authenticate, authorize } from '../../middleware/authenticate.js'
import { ROLES } from '../users/roles.js'
import {
  createStudentSchema,
  updateStudentSchema,
  listStudentsSchema,
  resetPasswordSchema,
} from './students.validator.js'

const router = Router()

// A faculty member's read-only view of their own department's students.
// Declared *before* the HOD-only guard below: Express runs middleware in
// declaration order, so the guard would otherwise reject this route too.
router.get(
  '/mine',
  authenticate,
  authorize(ROLES.FACULTY),
  validate(listStudentsSchema, 'query'),
  controller.mine,
)

// PRD 11 — Students (HOD only)
router.use(authenticate, authorize(ROLES.HOD))

router.get('/', validate(listStudentsSchema, 'query'), controller.list)
router.post('/', validate(createStudentSchema), controller.create)
router.get('/:id', controller.get)
router.patch('/:id', validate(updateStudentSchema), controller.update)
router.delete('/:id', controller.remove)
router.post('/:id/reset-password', validate(resetPasswordSchema), controller.resetPassword)

export default router
