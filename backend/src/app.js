import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import cookieParser from 'cookie-parser'
import pinoHttp from 'pino-http'

import { logger } from './config/logger.js'
import { corsOptions } from './middleware/authenticate.js'
import { apiLimiter } from './middleware/rateLimit.js'
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js'

import authRoutes from './modules/auth/auth.routes.js'
import studentRoutes from './modules/students/students.routes.js'
import facultyRoutes from './modules/faculty/faculty.routes.js'
import departmentRoutes from './modules/departments/department.routes.js'
import examRoutes from './modules/exams/exam.routes.js'
import questionRoutes from './modules/questions/question.routes.js'
import uploadRoutes from './modules/uploads/upload.routes.js'
import attemptRoutes from './modules/attempts/attempt.routes.js'
import resultRoutes from './modules/results/result.routes.js'
import notificationRoutes from './modules/notifications/notification.routes.js'
import auditRoutes from './modules/audit/audit.routes.js'
import dashboardRoutes from './modules/dashboard/dashboard.routes.js'
import { isDatabaseReady } from './config/db.js'

export function createApp() {
  const app = express()

  // Behind Render's proxy, express must honour X-Forwarded-For so that
  // rate limiting and audit logs record the real client IP.
  app.set('trust proxy', 1)

  app.use(helmet())
  app.use(cors(corsOptions))
  app.use(express.json({ limit: '1mb' })) // request-size limit (PRD 12)
  app.use(express.urlencoded({ extended: true, limit: '1mb' }))
  app.use(cookieParser())

  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req) => req.url === '/api/v1/health' },
      customLogLevel(_req, res, err) {
        if (err || res.statusCode >= 500) return 'error'
        if (res.statusCode >= 400) return 'warn'
        return 'info'
      },
      serializers: {
        req(req) {
          return { id: req.id, method: req.method, url: req.url }
        },
        res(res) {
          return { statusCode: res.statusCode }
        },
      },
    }),
  )

  /* ---------------- Health & readiness ---------------- */
  app.get('/api/v1/health', (_req, res) => {
    res.status(200).json({
      success: true,
      message: 'OK',
      data: { status: 'up', database: isDatabaseReady() ? 'ready' : 'unavailable' },
    })
  })

  /**
   * Server clock used by the frontend to correct its countdown (PRD 8.10).
   * The browser must never trust its own clock for exam timing.
   */
  app.get('/api/v1/time', (_req, res) => {
    res.status(200).json({
      success: true,
      message: 'OK',
      data: { serverTime: new Date().toISOString(), epoch: Date.now() },
    })
  })

  /* ---------------- Business routes ---------------- */
  app.use('/api/v1', apiLimiter)
  app.use('/api/v1/auth', authRoutes)
  app.use('/api/v1/students', studentRoutes)
  app.use('/api/v1/faculty', facultyRoutes)
  app.use('/api/v1/departments', departmentRoutes)
  app.use('/api/v1/exams', examRoutes)
  app.use('/api/v1/questions', questionRoutes)
  app.use('/api/v1/uploads', uploadRoutes)
  app.use('/api/v1/attempts', attemptRoutes)
  // PRD 8.13 — a student's own results, never anyone else's.
  app.use('/api/v1/results', resultRoutes)
  // PRD 8.15 — in-app notifications, always the caller's own inbox.
  app.use('/api/v1/notifications', notificationRoutes)
  // PRD 8.16 — the activity trail. HOD only, enforced in the router.
  app.use('/api/v1/audit', auditRoutes)

  app.use('/api/v1/dashboard', dashboardRoutes)

  /* ---------------- Errors ---------------- */
  app.use(notFoundHandler)
  app.use(errorHandler)

  return app
}

export default createApp
