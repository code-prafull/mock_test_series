/** Parses and clamps pagination inputs from a query string. */
export function parsePagination(query, { defaultLimit = 20, maxLimit = 100 } = {}) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1)
  const limit = Math.min(maxLimit, Math.max(1, Number.parseInt(query.limit, 10) || defaultLimit))
  return { page, limit, skip: (page - 1) * limit }
}

/** Builds a case-insensitive regex that is safe to embed in a query. */
export function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Reads a blank query value as "not supplied".
 *
 * A filter UI holds `''` for "no filter", and `?semester=` reaches the
 * validator as an empty string — which `z.coerce.number()` happily turns
 * into `0` and then rejects against `min(1)`. The caller never asked for a
 * semester, so the blank has to become `undefined` before coercion runs.
 * Feed it to `z.preprocess`.
 */
export function blankToUndefined(value) {
  return value === '' || value === null || value === undefined ? undefined : value
}
