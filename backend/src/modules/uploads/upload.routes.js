import { Router } from 'express'

import * as controller from './upload.controller.js'
import { authenticate, authorize } from '../../middleware/authenticate.js'
import { ROLES } from '../users/roles.js'

const router = Router()

router.use(authenticate)

// PRD 6.6 — secure uploads for the roles that author questions.
// Students never reach this router: they have no reason to store images.
router.post('/image', authorize(ROLES.HOD, ROLES.FACULTY), controller.uploadImage)
router.delete('/image/:publicId', authorize(ROLES.HOD, ROLES.FACULTY), controller.destroyImage)

export default router
