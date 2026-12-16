/** Standard JSON envelope for every API response (PRD 11). */

export function ok(res, data = null, message = 'OK', statusCode = 200) {
  return res.status(statusCode).json({ success: true, message, data })
}

export function created(res, data = null, message = 'Created') {
  return ok(res, data, message, 201)
}

export function fail(res, statusCode, message, code = 'ERROR', details = null) {
  return res.status(statusCode).json({ success: false, message, code, details })
}

/** Pagination metadata attached to list responses. */
export function paginated(res, { items, total, page, limit, message = 'OK' }) {
  return res.status(200).json({
    success: true,
    message,
    data: items,
    pagination: {
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      hasNext: page * limit < total,
      hasPrev: page > 1,
    },
  })
}
