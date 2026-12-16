import { Router } from 'express'
import * as controller from './faculty.controller.js'
import { validate } from '../../middleware/validate.js'
import { authenticate, authorize } from '../../middleware/authenticate.js'
import { ROLES } from '../users/roles.js'
import {
  createFacultySchema,
  updateFacultySchema,
  listFacultySchema,
  resetPasswordSchema,
} from './faculty.validator.js'

const router = Router()

// PRD 11 — Faculty (HOD only)
router.use(authenticate, authorize(ROLES.HOD))

router.get('/', validate(listFacultySchema, 'query'), controller.list)
router.post('/', validate(createFacultySchema), controller.create)
router.get('/:id', controller.get)
router.patch('/:id', validate(updateFacultySchema), controller.update)
router.delete('/:id', controller.remove)
router.post('/:id/reset-password', validate(resetPasswordSchema), controller.resetPassword)

export default router
