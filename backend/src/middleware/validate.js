import { ApiError } from '../utils/ApiError.js'

/**
 * Validates a request part with a Zod schema.
 *
 *   router.post('/', validate(loginSchema), controller.login)
 *   router.get('/',  validate(listSchema, 'query'), controller.list)
 *
 * Two details matter on Express 5:
 *  - `req.query` is a read-only getter that re-parses on every access, so
 *    the parsed result is stored on `req.validated.query` instead;
 *  - `req.body` is a normal property and is replaced with the parsed,
 *    stripped value, which is what prevents a client from smuggling extra
 *    fields such as `role` or `isAdmin` into a payload.
 */
export function validate(schema, source = 'body') {
  return (req, _res, next) => {
    const result = schema.safeParse(req[source])

    if (!result.success) {
      const details = result.error.issues.map((issue) => ({
        field: issue.path.join('.'),
        message: issue.message,
      }))
      return next(ApiError.badRequest('Validation failed', 'VALIDATION_ERROR', details))
    }

    req.validated = { ...req.validated, [source]: result.data }
    if (source === 'body') req.body = result.data

    return next()
  }
}

/** Reads a validated part, falling back to the raw one. */
export function validated(req, source) {
  return req.validated?.[source] ?? req[source]
}

export default validate
