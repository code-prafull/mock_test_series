import { Router } from 'express'
import * as controller from './department.controller.js'
import { validate } from '../../middleware/validate.js'
import { authenticate, authorize } from '../../middleware/authenticate.js'
import { ROLES } from '../users/roles.js'
import {
  createDepartmentSchema,
  updateDepartmentSchema,
  listDepartmentsSchema,
} from './department.validator.js'

const router = Router()

router.use(authenticate)

// Read access for everyone (exams and forms need the semester/section list)
router.get('/', authorize(ROLES.HOD, ROLES.FACULTY), validate(listDepartmentsSchema, 'query'), controller.list)
router.get('/:id', authorize(ROLES.HOD, ROLES.FACULTY), controller.get)

// Write access is HOD only (PRD 4.1)
router.post('/', authorize(ROLES.HOD), validate(createDepartmentSchema), controller.create)
router.patch('/:id', authorize(ROLES.HOD), validate(updateDepartmentSchema), controller.update)
router.delete('/:id', authorize(ROLES.HOD), controller.remove)

export default router
