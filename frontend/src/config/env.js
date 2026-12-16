/**
 * Central place for all frontend environment access.
 *
 * Values may be either relative (`/api/v1`) or absolute
 * (`https://api.example.com/api/v1`):
 *  - relative  → browser calls same origin, Vite proxy handles it in dev
 *  - absolute  → browser calls the backend directly (production on Vercel)
 */
const env = import.meta.env

function read(key, fallback) {
  const value = env[key]
  if (value === undefined || value === '') {
    if (import.meta.env.DEV) console.warn(`[env] ${key} not set — using fallback`)
    return fallback
  }
  return value
}

export const API_BASE_URL = read('VITE_API_BASE_URL', '/api/v1')

/** Empty string means "same origin as the page" (Vite proxy in dev). */
export const SOCKET_URL = read('VITE_SOCKET_URL', '')

/**
 * Socket.IO server is built in Phase 6. Until then the client must stay
 * disconnected, otherwise it retries every few seconds and floods the API
 * with 404s.
 */
export const SOCKETS_ENABLED = read('VITE_ENABLE_SOCKETS', 'false') === 'true'

/** Backend origin used by the Vite dev proxy. */
export const DEV_PROXY_TARGET = read('VITE_DEV_PROXY_TARGET', 'http://localhost:5000')

export const IS_DEV = env.DEV
export const IS_PROD = env.PROD
