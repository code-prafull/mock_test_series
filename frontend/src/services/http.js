import axios from 'axios'
import { API_BASE_URL } from '../config/env'
import { STORAGE_KEYS } from '../constants'
import { ApiError, toApiError } from './apiError'

/**
 * Single axios instance for the whole app.
 * - Same-origin in dev thanks to the Vite proxy, absolute URL in production.
 * - `withCredentials` keeps HTTP-only auth cookies flowing once the backend
 *   issues them (PRD 8.1 requires cookie-based sessions).
 */
const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  timeout: 15_000,
  headers: { 'Content-Type': 'application/json' },
})

/* ------------------------------------------------------------------ */
/* Request interceptor                                                 */
/* ------------------------------------------------------------------ */
api.interceptors.request.use((config) => {
  // Fallback only: prefer HTTP-only cookies so XSS cannot steal tokens.
  const token = localStorage.getItem(STORAGE_KEYS.ACCESS_TOKEN)
  if (token && !config.headers.Authorization) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

/* ------------------------------------------------------------------ */
/* Response interceptor: refresh once on 401, then surface a clean error */
/* ------------------------------------------------------------------ */
let isRefreshing = false
let waitQueue = []

function flushQueue(error, token = null) {
  waitQueue.forEach(({ resolve, reject }) => (error ? reject(error) : resolve(token)))
  waitQueue = []
}

/**
 * A 200 that is not JSON is almost always the SPA shell: a missing backend,
 * a wrong VITE_API_BASE_URL, or a proxy that answers /api/v1/* with
 * index.html. Unwrapping that as if it were the API makes the session look
 * signed-in with an HTML string for a user, so it is rejected up front.
 * Blob downloads (CSV export) are exempt — they are not JSON by design.
 */
function assertJsonResponse(response) {
  if (response.config?.responseType === 'blob' || response.config?.responseType === 'arraybuffer') {
    return response
  }

  const contentType = String(response.headers?.['content-type'] ?? '')
  if (contentType.includes('application/json')) return response

  return Promise.reject(
    new ApiError({
      message:
        'The API did not answer with JSON. The backend may be offline or the API URL is misconfigured.',
      status: response.status ?? 0,
      code: 'BAD_RESPONSE',
    }),
  )
}

api.interceptors.response.use(assertJsonResponse, async (error) => {
    const original = error.config
    const status = error?.response?.status
    /*
     * Only the calls that must never trigger a refresh: a 401 from /auth/login
     * is a wrong password, not an expired session. `/auth/me` is deliberately
     * absent — it is the bootstrap call, so treating it as an auth route dumped
     * a still-valid session (refresh cookie lives for days) onto the login
     * screen the moment the 15-minute access token expired.
     */
    const skipRefresh = [
      '/auth/login',
      '/auth/register',
      '/auth/refresh',
      '/auth/logout',
      '/auth/forgot-password',
      '/auth/reset-password',
    ].some((path) => original?.url?.includes(path))

    if (status === 401 && !original._retried && !skipRefresh) {
      original._retried = true

      if (isRefreshing) {
        // Another refresh is already in flight — queue this request behind it.
        return new Promise((resolve, reject) => {
          waitQueue.push({
            resolve: (token) => {
              original.headers.Authorization = `Bearer ${token}`
              resolve(api(original))
            },
            reject,
          })
        })
      }

      isRefreshing = true
      try {
        const { data } = await axios.post(`${API_BASE_URL}/auth/refresh`, {}, { withCredentials: true })
        const newToken = data?.data?.accessToken ?? null
        if (newToken) localStorage.setItem(STORAGE_KEYS.ACCESS_TOKEN, newToken)
        flushQueue(null, newToken)
        original.headers.Authorization = newToken ? `Bearer ${newToken}` : undefined
        return api(original)
      } catch (refreshError) {
        localStorage.removeItem(STORAGE_KEYS.ACCESS_TOKEN)
        localStorage.removeItem(STORAGE_KEYS.REFRESH_TOKEN)
        flushQueue(toApiError(refreshError))
        return Promise.reject(toApiError(refreshError))
      } finally {
        isRefreshing = false
      }
    }

    return Promise.reject(toApiError(error))
  },
)

/**
 * Unwraps `response.data.data` so callers receive the payload directly.
 * The backend contract is `{ success, message, data }` (PRD 11).
 */
export async function request(config) {
  try {
    const response = await api(config)
    return response.data?.data ?? response.data
  } catch (error) {
    throw error instanceof ApiError ? error : toApiError(error)
  }
}

/** Returns the whole `{ success, message, data, pagination }` envelope. */
export async function requestFull(config) {
  try {
    const response = await api(config)
    return response.data
  } catch (error) {
    throw error instanceof ApiError ? error : toApiError(error)
  }
}

/**
 * Drops empty values from a query object.
 *
 * Filter UIs hold `''` for "no filter", and axios happily serialises that to
 * `?semester=` — which `z.coerce.number()` then turns into `0` and rejects
 * against `min(1)`. The result is a "Validation failed" on a screen that
 * never asked for a filter, so empties are removed before they leave.
 */
export function cleanParams(params) {
  return Object.fromEntries(
    Object.entries(params ?? {}).filter(([, value]) => value !== '' && value != null),
  )
}

export const http = {
  get: (url, params, config) => request({ method: 'GET', url, params, ...config }),
  post: (url, body, config) => request({ method: 'POST', url, data: body, ...config }),
  patch: (url, body, config) => request({ method: 'PATCH', url, data: body, ...config }),
  put: (url, body, config) => request({ method: 'PUT', url, data: body, ...config }),
  delete: (url, config) => request({ method: 'DELETE', url, ...config }),

  /**
   * Paginated list call. The `pagination` block sits *beside* `data` in the
   * envelope, so the usual `response.data.data` unwrap would discard it —
   * this returns both halves as one object instead.
   */
  list: async (url, params, config) => {
    const body = await requestFull({ method: 'GET', url, params, ...config })
    return {
      items: body?.data ?? [],
      pagination: body?.pagination ?? null,
      message: body?.message ?? 'OK',
    }
  },
}

export default api
