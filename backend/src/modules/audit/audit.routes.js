import { Router } from 'express'
import * as controller from './audit.controller.js'
import { validate } from '../../middleware/validate.js'
import { authenticate, authorize } from '../../middleware/authenticate.js'
import { ROLES } from '../users/roles.js'
import { listAuditSchema } from './audit.validator.js'

const router = Router()

// Audit logs expose who did what across the whole system, so they are HOD
// only — the same audience as the nav entry that links here.
router.use(authenticate, authorize(ROLES.HOD))

router.get('/', validate(listAuditSchema, 'query'), controller.list)
router.get('/actions', controller.actions)

export default router
