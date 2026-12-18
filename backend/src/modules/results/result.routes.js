import { Router } from 'express'

import * as controller from './result.controller.js'
import { validate } from '../../middleware/validate.js'
import { authenticate, authorize } from '../../middleware/authenticate.js'
import { ROLES } from '../users/roles.js'
import { listResultsSchema, evaluateSchema, myResultsSchema } from './result.validator.js'

/**
 * Mounted at /api/v1/exams/:examId/results.
 *
 * Reads are open to HOD and faculty (scoped to their own examinations in the
 * service); the publication verbs are additionally re-checked as HOD-only in
 * the service, because hiding a route is not the security boundary.
 */
const router = Router({ mergeParams: true })

router.use(authenticate)

router.get('/', authorize(ROLES.HOD, ROLES.FACULTY), validate(listResultsSchema, 'query'), controller.list)
router.get('/analysis', authorize(ROLES.HOD, ROLES.FACULTY), controller.analysis)
router.get('/export', authorize(ROLES.HOD, ROLES.FACULTY), controller.exportCsv)
router.get('/export/pdf', authorize(ROLES.HOD, ROLES.FACULTY), controller.exportResultsPdf)

router.post('/evaluate', authorize(ROLES.HOD, ROLES.FACULTY), validate(evaluateSchema), controller.evaluate)
router.post('/publish', authorize(ROLES.HOD), controller.publish)
router.post('/hold', authorize(ROLES.HOD), controller.hold)

/* ---- The student's own results (PRD 8.13) ----
 * Declared after the literal paths above and before `/:resultId`, and the
 * service filters every read by `studentId`, so one student can never reach
 * another's result by guessing an id. */
router.get('/mine', authorize(ROLES.STUDENT), validate(myResultsSchema, 'query'), controller.mine)
router.get('/:resultId', authorize(ROLES.STUDENT), controller.getMine)

export default router
