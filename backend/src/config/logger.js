import pino from 'pino'
import { env, isProduction } from './env.js'

/**
 * Structured logging (PRD 5.2 — Pino).
 * In production logs are JSON for ingestion; locally they are human readable.
 */
export const logger = pino({
  level: env.LOG_LEVEL,
  base: { service: 'cse-exam-api', env: env.NODE_ENV },
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'password',
      'passwordHash',
      '*.password',
      '*.passwordHash',
      'accessToken',
      'refreshToken',
    ],
    censor: '[REDACTED]',
  },
  transport: isProduction
    ? undefined
    : {
        target: 'pino-pretty',
        options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname,service,env' },
      },
})

export default logger
