import { useCallback, useEffect, useRef, useState } from 'react'
import { toApiError } from '../services/apiError'

/**
 * Minimal data-fetching hook: `{ data, error, loading, refetch, setData }`.
 *
 * Deliberately tiny — no cache, no dedupe. These screens are simple CRUD
 * lists where refetch-after-action is the behaviour we want.
 *
 *   const { data, loading, refetch } = useApi(() => departmentsApi.list())
 *
 * The fetch runs once on mount. Any later load (a filter change, a saved
 * action) goes through `refetch`, optionally with arguments forwarded to the
 * fetch function:
 *
 *   const { data } = useApi((f = filters) => examsApi.list(f))
 *   refetch({ status: 'LIVE', page: 1 })   // → examsApi.list({ ... })
 *
 * Doing it this way — instead of a dependency array — keeps the effect's
 * dependency list statically checkable and guarantees `refetch` always sees
 * the values you just computed in the event handler.
 */
export function useApi(fn, { immediate = true } = {}) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(Boolean(immediate))

  const alive = useRef(true)
  const requestId = useRef(0)
  const fnRef = useRef(fn)

  // Track the latest closure without writing to a ref during render.
  useEffect(() => {
    fnRef.current = fn
  })

  const execute = useCallback(async (showLoading, args = []) => {
    const id = ++requestId.current
    const isCurrent = () => alive.current && requestId.current === id

    if (showLoading) setLoading(true)
    setError(null)

    try {
      const result = await fnRef.current(...args)
      if (isCurrent()) setData(result)
      return result
    } catch (caught) {
      if (isCurrent()) setError(toApiError(caught))
      return undefined
    } finally {
      if (showLoading && isCurrent()) setLoading(false)
    }
  }, [])

  // Deferred so the effect body itself never calls setState synchronously;
  // the fetch still starts on the very next tick.
  const refetch = useCallback((...args) => execute(true, args), [execute])

  useEffect(() => {
    alive.current = true
    let cancelled = false

    if (immediate) {
      Promise.resolve().then(() => {
        if (!cancelled) execute(true)
      })
    }

    return () => {
      cancelled = true
      alive.current = false
    }
  }, [immediate, execute])

  return { data, error, loading, refetch, setData, setError }
}

export default useApi
