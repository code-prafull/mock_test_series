import { Router } from 'express'
import * as controller from './notification.controller.js'
import { validate } from '../../middleware/validate.js'
import { authenticate } from '../../middleware/authenticate.js'
import { listNotificationsSchema } from './notification.validator.js'

const router = Router()

// Every handler is scoped to `req.auth.userId` — there is no route here that
// can read another account's inbox (PRD 8.15 is in-app and per-user).
router.use(authenticate)

router.get('/', validate(listNotificationsSchema, 'query'), controller.list)
router.get('/unread-count', controller.unreadCount)
router.post('/read-all', controller.readAll)
router.patch('/:id/read', controller.readOne)

export default router
