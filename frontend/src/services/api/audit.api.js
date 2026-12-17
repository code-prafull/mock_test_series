import { http, cleanParams, requestFull } from '../http'

/**
 * PRD 8.16 — the activity trail.
 *
 * Read-only and HOD-only on the server; this client therefore never sends an
 * actorId. Filters are passed straight through as query params and dropped
 * when empty so the URL stays clean.
 */
export const auditApi = {
  /** Newest-first page of audit rows plus its pagination block. */
  list: async (params) => {
    const body = await requestFull({ method: 'GET', url: '/audit', params: cleanParams(params) })
    return {
      items: body?.data ?? [],
      pagination: body?.pagination ?? null,
    }
  },

  /**
   * The actions the log actually holds, for the filter menu. Derived from
   * the collection so a new audit point shows up without a code change here.
   */
  actions: async () => {
    const data = await http.get('/audit/actions')
    return data?.actions ?? []
  },
}

export default auditApi
