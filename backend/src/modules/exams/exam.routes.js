import { Router } from 'express'
import * as controller from './exam.controller.js'
import paperRoutes from './examPaper.routes.js'
import * as attemptController from '../attempts/attempt.controller.js'
import * as monitoringController from './monitoring.controller.js'
import resultRoutes from '../results/result.routes.js'
import { validate } from '../../middleware/validate.js'
import { authenticate, authorize } from '../../middleware/authenticate.js'
import { ROLES } from '../users/roles.js'
import {
  createExamSchema,
  updateExamSchema,
  listExamsSchema,
  terminateSchema,
  monitoringSchema,
} from './exam.validator.js'

const router = Router()

router.use(authenticate)

// PRD 11 — Examinations (HOD creates/assigns; assigned faculty manage too)
router.get('/', authorize(ROLES.HOD, ROLES.FACULTY), validate(listExamsSchema, 'query'), controller.list)
router.post('/', authorize(ROLES.HOD, ROLES.FACULTY), validate(createExamSchema), controller.create)
router.get('/:id', authorize(ROLES.HOD, ROLES.FACULTY), controller.get)
router.patch('/:id', authorize(ROLES.HOD, ROLES.FACULTY), validate(updateExamSchema), controller.update)

// PRD 8.11 — live monitoring. Staff-only, and re-checked against the paper's
// assignment in the service so a faculty member cannot watch someone else's
// examination by guessing an id.
router.get(
  '/:id/monitoring',
  authorize(ROLES.HOD, ROLES.FACULTY),
  validate(monitoringSchema, 'query'),
  monitoringController.monitoring,
)
router.get('/:id/monitoring/summary', authorize(ROLES.HOD, ROLES.FACULTY), monitoringController.summary)

// PRD 8.8 — question paper built from the bank. Declared before the
// lifecycle verbs so `/exams/:id/questions` is never read as a transition.
router.use('/:examId/questions', paperRoutes)

// PRD 8.13 / 8.14 — evaluation, reporting, publication and CSV export.
router.use('/:examId/results', resultRoutes)

// PRD 11 — Attempts. Students only: staff monitor through separate
// endpoints, so a faculty token cannot be replayed as a student attempt.
router.post('/:examId/attempts', authorize(ROLES.STUDENT), attemptController.start)

// Lifecycle — destructive verbs (cancel/terminate) are re-checked in the
// service as HOD-only, so hiding the route is not the security boundary.
router.post('/:id/publish', authorize(ROLES.HOD, ROLES.FACULTY), controller.publish)
router.post('/:id/start', authorize(ROLES.HOD, ROLES.FACULTY), controller.start)
router.post('/:id/pause', authorize(ROLES.HOD, ROLES.FACULTY), controller.pause)
router.post('/:id/resume', authorize(ROLES.HOD, ROLES.FACULTY), controller.resume)
router.post('/:id/complete', authorize(ROLES.HOD, ROLES.FACULTY), controller.complete)
router.post('/:id/cancel', authorize(ROLES.HOD, ROLES.FACULTY), controller.cancel)
router.post('/:id/terminate', authorize(ROLES.HOD, ROLES.FACULTY), validate(terminateSchema), controller.terminate)

export default router
