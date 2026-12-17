import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useDispatch } from 'react-redux'

import { notificationsApi } from '../../services/api/notifications.api'
import { getSocket, socketsAvailable } from '../../services/socket'
import { pushToast } from '../../store/slices/uiSlice'
import { useAuth } from '../../hooks/useAuth'
import { formatRelativeTime } from '../../utils/format'
import { cx } from '../../utils/cx'
import { metaFor } from './notificationMeta'

/**
 * Header bell (PRD 9.7): unread badge plus a dropdown of the five most
 * recent notifications, with a link through to the full inbox.
 *
 * The badge is *server* state, never guessed: it is read once on mount and
 * again whenever the dropdown opens, and a `notification:new` socket event
 * bumps it and refreshes the list in the same tick. A dropped packet can
 * therefore leave the badge one behind at worst — the inbox page re-reads on
 * every visit and corrects it.
 *
 * Marking read is optimistic (the row greys out immediately) and rolled back
 * by a refetch if the request fails, because a slow inbox must not feel like
 * a broken one.
 */
export function NotificationBell() {
  const { isAuthenticated } = useAuth()
  const dispatch = useDispatch()

  const [open, setOpen] = useState(false)
  const [items, setItems] = useState([])
  const [unreadCount, setUnreadCount] = useState(0)
  const wrapRef = useRef(null)

  const refresh = useCallback(async () => {
    try {
      const data = await notificationsApi.list({ limit: 5 })
      setItems(data.items)
      setUnreadCount(data.unreadCount)
    } catch {
      // The bell is a convenience: on failure it simply keeps the count it
      // already has. The inbox page is where fetch errors are surfaced.
    }
  }, [])

  // Initial badge. Signed-out visitors never ask for someone's inbox.
  // Deferred a tick so the effect body itself never writes state — the same
  // convention `useApi` uses for its first fetch.
  useEffect(() => {
    if (!isAuthenticated) return undefined
    let cancelled = false
    Promise.resolve().then(() => {
      if (!cancelled) refresh()
    })
    return () => {
      cancelled = true
    }
  }, [isAuthenticated, refresh])

  // Realtime: one event, one badge bump, one toast, one list refresh.
  useEffect(() => {
    if (!isAuthenticated || !socketsAvailable()) return undefined
    const socket = getSocket()
    if (!socket) return undefined

    const onNotification = (payload) => {
      setUnreadCount((count) => count + 1)
      dispatch(
        pushToast({
          // Title and body both arrive on the socket, so the toast needs no
          // fetch of its own to say what happened (PRD 9.8).
          message: payload?.body
            ? `${payload.title} — ${payload.body}`
            : (payload?.title ?? 'New notification'),
          type: 'info',
        }),
      )
      refresh()
    }

    socket.on('notification:new', onNotification)
    return () => socket.off('notification:new', onNotification)
  }, [isAuthenticated, dispatch, refresh])

  // Close on outside click and on Escape — a dropdown that traps the page
  // is worse than no dropdown.
  useEffect(() => {
    if (!open) return undefined

    const onPointerDown = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false)
    }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false)
    }

    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  function toggle() {
    const next = !open
    setOpen(next)
    // Opening is a fresh look at the inbox, not a replay of the last visit.
    if (next) refresh()
  }

  async function markRead(id) {
    // Optimistic: the row greys out now; the server agrees a moment later.
    setItems((rows) => rows.map((row) => (row.id === id ? { ...row, isRead: true } : row)))
    setUnreadCount((count) => Math.max(0, count - 1))
    try {
      await notificationsApi.markRead(id)
    } catch {
      refresh()
    }
  }

  async function markAllRead() {
    setItems((rows) => rows.map((row) => ({ ...row, isRead: true })))
    setUnreadCount(0)
    try {
      await notificationsApi.markAllRead()
    } catch {
      refresh()
    }
  }

  if (!isAuthenticated) return null

  const badge = unreadCount > 99 ? '99+' : unreadCount

  return (
    <div className="relative" ref={wrapRef}>
      <button
        type="button"
        onClick={toggle}
        aria-label={
          unreadCount > 0
            ? `Notifications, ${unreadCount} unread`
            : 'Notifications'
        }
        aria-expanded={open}
        aria-haspopup="menu"
        className={cx(
          'relative rounded-lg p-2 text-slate-600 transition-colors hover:bg-slate-100',
          open && 'bg-slate-100',
        )}
      >
        <span aria-hidden="true">🔔</span>
        {unreadCount > 0 && (
          <span
            className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-semibold leading-none text-white"
            aria-hidden="true"
          >
            {badge}
          </span>
        )}
      </button>

      {open && (
        <div
          role="menu"
          aria-label="Recent notifications"
          className="absolute right-0 z-30 mt-2 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <p className="text-sm font-semibold text-slate-900">Notifications</p>
            <button
              type="button"
              onClick={markAllRead}
              disabled={unreadCount === 0}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-500 disabled:text-slate-400"
            >
              Mark all read
            </button>
          </div>

          {items.length === 0 ? (
            <p className="px-4 py-6 text-center text-sm text-slate-500">
              Nothing yet. Examination announcements appear here.
            </p>
          ) : (
            <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
              {items.map((row) => {
                const meta = metaFor(row.type)
                return (
                  <li key={row.id}>
                    <button
                      type="button"
                      onClick={() => !row.isRead && markRead(row.id)}
                      className={cx(
                        'flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50',
                        row.isRead && 'opacity-60',
                      )}
                    >
                      <span aria-hidden="true" className="mt-0.5 text-sm">
                        {meta.icon}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2">
                          <span className="truncate text-sm font-medium text-slate-900">
                            {row.title}
                          </span>
                          {!row.isRead && (
                            <span
                              aria-label="Unread"
                              className="h-2 w-2 shrink-0 rounded-full bg-indigo-600"
                            />
                          )}
                        </span>
                        <span className="mt-0.5 block line-clamp-2 text-xs text-slate-500">
                          {row.body}
                        </span>
                        <span className="mt-1 block text-[11px] text-slate-400">
                          {formatRelativeTime(row.createdAt)}
                        </span>
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}

          <div className="border-t border-slate-100 px-4 py-2.5 text-center">
            <Link
              to="/notifications"
              onClick={() => setOpen(false)}
              className="text-xs font-medium text-indigo-600 hover:text-indigo-500"
            >
              View all notifications
            </Link>
          </div>
        </div>
      )}
    </div>
  )
}

export default NotificationBell
