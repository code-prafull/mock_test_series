import { Router } from 'express'

import * as controller from './dashboard.controller.js'
import { authenticate, authorize } from '../../middleware/authenticate.js'
import { ROLES } from '../users/roles.js'

/**
 * Dashboard counters, mounted at /dashboard by app.js.
 *
 * Read-only and cheap: staff open the overview often, and every number here
 * is a count rather than a document payload.
 */
const router = Router()

router.use(authenticate)
router.get('/', authorize(ROLES.HOD, ROLES.FACULTY), controller.overview)

export default router
