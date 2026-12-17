import { http, requestFull } from '../http'

/**
 * PRD 8.15 — in-app notifications.
 *
 * Every route is scoped to the caller's own inbox by the backend, so this
 * client never sends a userId: there is nothing to send, and nothing that
 * could be pointed at somebody else's rows.
 */
export const notificationsApi = {
  /**
   * The caller's inbox, newest first.
   * Returns `{ items, pagination, unreadCount }` — the unread total rides the
   * same response so one fetch can paint both the list and the bell.
   */
  list: async (params) => {
    const body = await requestFull({ method: 'GET', url: '/notifications', params })
    return {
      items: body?.data ?? [],
      pagination: body?.pagination ?? null,
      unreadCount: body?.unreadCount ?? 0,
    }
  },

  /** Cheap badge read for the header — one indexed count, no document fetch. */
  unreadCount: async () => {
    const data = await http.get('/notifications/unread-count')
    return data?.unreadCount ?? 0
  },

  /** Marks one notification read. Already-read is a no-op, never an error. */
  markRead: (id) => http.patch(`/notifications/${id}/read`),

  /** Marks the whole inbox read. Returns how many changed. */
  markAllRead: async () => {
    const data = await http.post('/notifications/read-all', {})
    return data?.updated ?? 0
  },
}

export default notificationsApi
