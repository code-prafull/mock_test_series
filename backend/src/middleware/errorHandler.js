import { ZodError } from 'zod'
import mongoose from 'mongoose'
import { ApiError } from '../utils/ApiError.js'
import { logger } from '../config/logger.js'
import { isProduction } from '../config/env.js'
import { fail } from '../shared/response.js'

/** Converts framework/domain errors into the standard error envelope. */
function normalise(error) {
  if (error instanceof ApiError) return error

  if (error instanceof ZodError) {
    const details = error.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    }))
    return new ApiError(400, 'Validation failed', 'VALIDATION_ERROR', details)
  }

  if (error instanceof mongoose.Error.CastError) {
    return new ApiError(400, `Invalid value for "${error.path}"`, 'INVALID_ID')
  }

  if (error?.name === 'ValidationError' && error instanceof mongoose.Error.ValidationError) {
    const details = Object.values(error.errors).map((e) => ({
      field: e.path,
      message: e.message,
    }))
    return new ApiError(400, 'Validation failed', 'VALIDATION_ERROR', details)
  }

  // MongoDB duplicate key (unique index on rollNumber / email).
  if (error?.code === 11000) {
    const fields = Object.keys(error.keyValue || {}).join(', ')
    return new ApiError(409, `A record with that ${fields} already exists`, 'DUPLICATE_KEY')
  }

  // Multipart failures raised by multer before the upload service runs.
  if (error?.name === 'MulterError') {
    if (error.code === 'LIMIT_FILE_SIZE') {
      return new ApiError(400, 'Image must be 5 MB or smaller', 'FILE_TOO_LARGE')
    }
    if (error.code === 'LIMIT_FILE_COUNT') {
      return new ApiError(400, 'Upload one image at a time', 'TOO_MANY_FILES')
    }
    if (error.code === 'LIMIT_UNEXPECTED_FILE') {
      return new ApiError(400, 'Send the image in a field called "image"', 'UNEXPECTED_FILE')
    }
    return new ApiError(400, 'The image could not be read', 'UPLOAD_ERROR')
  }

  return new ApiError(500, 'Something went wrong on our end', 'INTERNAL_ERROR')
}

/** 404 for any request that reached no route. */
export function notFoundHandler(req, res, next) {
  next(ApiError.notFound(`Route ${req.method} ${req.originalUrl} does not exist`))
}

/** Central error handler — the only place that formats failures (PRD 11). */
export function errorHandler(error, req, res, _next) {
  const apiError = normalise(error)
  const status = apiError.statusCode

  const logPayload = {
    req: { method: req.method, url: req.originalUrl, id: req.id },
    status,
    code: apiError.code,
    err: error,
  }

  if (status >= 500) logger.error(logPayload, 'Request failed')
  else logger.warn(logPayload, 'Request rejected')

  // Never leak internals (stack traces, Mongo details) to clients.
  fail(
    res,
    status,
    apiError.message,
    apiError.code,
    isProduction ? apiError.details ?? null : apiError.details,
  )
}
