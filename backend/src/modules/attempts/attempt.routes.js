import { Router } from 'express'

import * as controller from './attempt.controller.js'
import { validate } from '../../middleware/validate.js'
import { authenticate, authorize } from '../../middleware/authenticate.js'
import { ROLES } from '../users/roles.js'
import { saveAnswerSchema, submitAttemptSchema, reportViolationSchema } from './attempt.validator.js'

/**
 * Attempt routes, mounted at /attempts by app.js.
 *
 * Students only. Staff monitoring lives behind its own endpoints (PRD 8.11)
 * so a faculty token can never be replayed against a student's attempt.
 *
 * `/available` is declared before `/:attemptId` — both are single-segment
 * paths, and route order decides which one wins.
 */
const router = Router()

router.use(authenticate)
router.use(authorize(ROLES.STUDENT))

router.get('/available', controller.myExams)

router.get('/:attemptId', controller.get)
router.get('/:attemptId/questions', controller.questions)
router.get('/:attemptId/answers', controller.answers)
router.put('/:attemptId/answers/:questionId', validate(saveAnswerSchema), controller.saveAnswer)
router.post('/:attemptId/violations', validate(reportViolationSchema), controller.reportViolation)
router.post('/:attemptId/submit', validate(submitAttemptSchema), controller.submit)

export default router
