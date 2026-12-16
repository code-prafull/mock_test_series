import { Router } from 'express'

import * as controller from './question.controller.js'
import { validate } from '../../middleware/validate.js'
import { authenticate, authorize } from '../../middleware/authenticate.js'
import { ROLES } from '../users/roles.js'
import {
  createQuestionSchema,
  updateQuestionSchema,
  listQuestionsSchema,
  importQuestionsSchema,
} from './question.validator.js'

const router = Router()

router.use(authenticate)

// PRD 8.7 / 11 — question bank.
// Students are excluded: this router carries the answer key (PRD 12).
// The HOD manages the whole bank; faculty create and edit their own.
const staff = authorize(ROLES.HOD, ROLES.FACULTY)

// Declared before `/:id` so "filters" is never read as an id.
router.get('/filters', staff, controller.filters)
router.get('/', staff, validate(listQuestionsSchema, 'query'), controller.list)
router.post('/', staff, validate(createQuestionSchema), controller.create)
router.post('/import', staff, validate(importQuestionsSchema), controller.importBulk)
router.get('/:id', staff, controller.get)
router.patch('/:id', staff, validate(updateQuestionSchema), controller.update)
router.delete('/:id', staff, controller.remove)

export default router
