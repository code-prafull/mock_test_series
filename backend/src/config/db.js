import mongoose from 'mongoose'
import { env } from './env.js'
import { logger } from './logger.js'

mongoose.set('strictQuery', true)

/**
 * MongoDB connection (PRD 6.4 — MongoDB Atlas is the authoritative store).
 * The server keeps serving requests on a transient outage but reports
 * readiness as unhealthy so the orchestrator can act.
 */
export async function connectDatabase() {
  mongoose.connection.on('connected', () => logger.info('MongoDB connected'))
  mongoose.connection.on('error', (err) => logger.error({ err }, 'MongoDB error'))
  mongoose.connection.on('disconnected', () => logger.warn('MongoDB disconnected'))

  await mongoose.connect(env.MONGODB_URI, {
    serverSelectionTimeoutMS: 10_000,
    maxPoolSize: 20, // sized for 500 concurrent students (PRD 13.1)
    minPoolSize: 2,
    socketTimeoutMS: 45_000,
    autoIndex: !isProductionLike(),
  })

  return mongoose.connection
}

function isProductionLike() {
  return env.NODE_ENV === 'production'
}

export async function disconnectDatabase() {
  await mongoose.disconnect()
}

export function isDatabaseReady() {
  return mongoose.connection.readyState === 1
}
