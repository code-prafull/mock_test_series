/**
 * Application error with an HTTP status and a machine-readable code.
 * Everything thrown as an ApiError is rendered by the error handler
 * in the standard response envelope (PRD 11).
 */
export class ApiError extends Error {
  constructor(statusCode, message, code = 'ERROR', details = null) {
    super(message)
    this.name = 'ApiError'
    this.statusCode = statusCode
    this.code = code
    this.details = details
    this.isOperational = true
    Error.captureStackTrace(this, this.constructor)
  }

  static badRequest(message = 'Invalid request', code = 'BAD_REQUEST', details = null) {
    return new ApiError(400, message, code, details)
  }

  static unauthorized(message = 'Authentication required', code = 'UNAUTHORIZED') {
    return new ApiError(401, message, code)
  }

  static forbidden(message = 'You do not have access to this resource', code = 'FORBIDDEN') {
    return new ApiError(403, message, code)
  }

  static notFound(message = 'Resource not found', code = 'NOT_FOUND') {
    return new ApiError(404, message, code)
  }

  static conflict(message = 'Resource already exists', code = 'CONFLICT', details = null) {
    return new ApiError(409, message, code, details)
  }

  static tooMany(message = 'Too many requests', code = 'RATE_LIMITED') {
    return new ApiError(429, message, code)
  }

  static internal(message = 'Something went wrong on our end', code = 'INTERNAL_ERROR') {
    return new ApiError(500, message, code)
  }
}

export default ApiError
