/** Normalised error shape every caller can rely on. */
export class ApiError extends Error {
  constructor({ message, status = 0, code = 'UNKNOWN', details = null, requestId = null }) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.details = details
    this.requestId = requestId
  }
}

/**
 * Converts an axios failure into an ApiError so components never have to
 * inspect axios internals. Network failures (no response) become status 0.
 */
export function toApiError(error) {
  if (error instanceof ApiError) return error

  const response = error?.response
  if (!response) {
    return new ApiError({
      message: 'Unable to reach the server. Check your connection and try again.',
      status: 0,
      code: 'NETWORK_ERROR',
    })
  }

  const payload = response.data || {}
  return new ApiError({
    message: payload.message || 'Something went wrong. Please try again.',
    status: response.status,
    code: payload.code || 'API_ERROR',
    details: payload.details || null,
    requestId: response.headers?.['x-request-id'] || null,
  })
}

/**
 * Turns an error into a sentence a user can act on.
 *
 * The envelope carries `message` ("Validation failed") plus a `details` array
 * naming the offending fields; showing only the message leaves the user with
 * no idea what to correct, so the two are joined here.
 */
export function describeApiError(error, fallback = 'Something went wrong. Please try again.') {
  if (!(error instanceof ApiError)) return fallback

  const details = (error.details ?? [])
    .map((d) => (d?.field ? `${d.field}: ${d.message}` : d?.message))
    .filter(Boolean)
    .join(' · ')

  return details ? `${error.message} — ${details}` : error.message
}
