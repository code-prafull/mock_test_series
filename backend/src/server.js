import { createApp } from './app.js'
import { connectDatabase, disconnectDatabase } from './config/db.js'
import { env } from './config/env.js'
import { logger } from './config/logger.js'
import { initRealtime, closeRealtime } from './realtime/io.js'
import { startJobs, stopJobs } from './jobs/index.js'

async function bootstrap() {
  await connectDatabase()

  const app = createApp()
  const server = app.listen(env.PORT, () => {
    logger.info(`API listening on http://localhost:${env.PORT}/api/v1`)
  })

  // Long-lived sockets must not be killed by the default 5s close timeout.
  server.keepAliveTimeout = 65_000
  server.headersTimeout = 66_000

  // PRD Phase 6 — Socket.IO rides the same HTTP server, so there is no second
  // port to expose and no extra CORS surface.
  await initRealtime(server)

  // PRD Phase 8 — scheduled reconciliation. Started after the database so the
  // first tick cannot fire against a closed connection.
  startJobs()

  let shuttingDown = false
  async function shutdown(signal) {
    if (shuttingDown) return
    shuttingDown = true
    logger.info(`${signal} received — shutting down gracefully`)

    // Jobs drain before the database goes: an in-flight sweep must not be
    // cut off mid-write, and it needs Mongo to finish.
    await stopJobs().catch(() => {})
    await closeRealtime().catch(() => {})
    server.close(async () => {
      await disconnectDatabase()
      logger.info('Shutdown complete')
      process.exit(0)
    })

    // Never hang forever if a connection refuses to drain.
    setTimeout(() => {
      logger.error('Forced shutdown after timeout')
      process.exit(1)
    }, 15_000).unref()
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'Unhandled promise rejection')
  })
  process.on('uncaughtException', (err) => {
    logger.fatal({ err }, 'Uncaught exception — exiting')
    process.exit(1)
  })
}

bootstrap().catch((error) => {
  logger.fatal({ err: error }, 'Failed to start server')
  process.exit(1)
})
