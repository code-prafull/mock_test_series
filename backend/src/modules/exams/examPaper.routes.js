import { Router } from 'express'

import * as controller from './examPaper.controller.js'
import { validate } from '../../middleware/validate.js'
import { authenticate, authorize } from '../../middleware/authenticate.js'
import { ROLES } from '../users/roles.js'
import { attachQuestionsSchema, updatePaperRowSchema, reorderPaperSchema } from './examPaper.validator.js'

/**
 * Paper routes, mounted at /exams/:examId/questions by exam.routes.js.
 * mergeParams exposes `examId` from the parent path.
 *
 * Authentication is repeated here so this router is correct on its own;
 * running it twice under the parent is harmless (it just re-verifies JWT).
 */
const router = Router({ mergeParams: true })

router.use(authenticate)

const staff = authorize(ROLES.HOD, ROLES.FACULTY)

router.get('/', staff, controller.list)
router.post('/', staff, validate(attachQuestionsSchema), controller.attach)
router.put('/order', staff, validate(reorderPaperSchema), controller.reorder)
router.patch('/:questionId', staff, validate(updatePaperRowSchema), controller.updateRow)
router.delete('/:questionId', staff, controller.detach)

export default router
