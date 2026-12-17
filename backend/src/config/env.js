import { config } from 'dotenv'
import { z } from 'zod'

config()

/**
 * Every environment variable is validated once at startup (PRD 6.8).
 * Failing fast here beats a mysterious crash during a live examination.
 */
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),

  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),

  REDIS_URL: z.string().optional().default(''),

  JWT_ACCESS_SECRET: z.string().min(16, 'JWT_ACCESS_SECRET must be at least 16 chars'),
  JWT_REFRESH_SECRET: z.string().min(16, 'JWT_REFRESH_SECRET must be at least 16 chars'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL: z.string().default('7d'),

  FRONTEND_ORIGIN: z.string().url().default('http://localhost:5174'),

  CLOUDINARY_CLOUD_NAME: z.string().optional().default(''),
  CLOUDINARY_API_KEY: z.string().optional().default(''),
  CLOUDINARY_API_SECRET: z.string().optional().default(''),

  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  /** How long before a paper opens that students are reminded (PRD 8.15). */
  REMINDER_LEAD_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
})

const parsed = schema.safeParse(process.env)

if (!parsed.success) {
  console.error('\n❌ Invalid environment configuration:\n')
  for (const issue of parsed.error.issues) {
    console.error(`   • ${issue.path.join('.')}: ${issue.message}`)
  }
  console.error('\nSee backend/.env.example for the required variables.\n')
  process.exit(1)
}

export const env = parsed.data
export const isProduction = env.NODE_ENV === 'production'
export const isTest = env.NODE_ENV === 'test'

/** True when Cloudinary is fully configured. */
export const cloudinaryEnabled = Boolean(
  env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET,
)

/** True when Redis is configured (Socket.IO adapter, presence, BullMQ). */
export const redisEnabled = Boolean(env.REDIS_URL)

export default env
