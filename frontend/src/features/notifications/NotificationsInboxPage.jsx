import { useState } from 'react'

import { notificationsApi } from '../../services/api/notifications.api'
import { useApi } from '../../hooks/useApi'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { formatRelativeTime } from '../../utils/format'
import { cx } from '../../utils/cx'
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  LoadingState,
} from '../../components/ui'
import { metaFor } from './notificationMeta'

const PAGE_SIZE = 10

/**
 * The full inbox (PRD 9.7).
 *
 * Scoped to the signed-in student by the backend — there is no request here
 * that can name somebody else's rows, and a foreign id comes back as a 404.
 *
 * Paging goes through `refetch(page, unreadOnly)` rather than hoping a state
 * change re-runs the effect: `useApi` fetches once on mount and only refetches
 * when asked, so the new values are passed in explicitly.
 */
export function NotificationsInboxPage() {
  useDocumentTitle('Notifications')

  const [page, setPage] = useState(1)
  const [unreadOnly, setUnreadOnly] = useState(false)

  const { data, loading, error, refetch, setData } = useApi(
    (p = page, u = unreadOnly) =>
      notificationsApi.list({
        page: p,
        limit: PAGE_SIZE,
        unreadOnly: u ? 'true' : 'false',
      }),
  )

  const items = data?.items ?? []
  const pagination = data?.pagination
  const unreadCount = data?.unreadCount ?? 0

  function goPage(next) {
    setPage(next)
    refetch(next, unreadOnly)
  }

  function toggleUnreadOnly(next) {
    setUnreadOnly(next)
    setPage(1)
    refetch(1, next)
  }

  /** Optimistic: the row greys out now, the server agrees a moment later. */
  function applyRead(id) {
    setData((current) =>
      current
        ? {
            ...current,
            items: current.items.map((row) =>
              row.id === id
                ? { ...row, isRead: true, readAt: new Date().toISOString() }
                : row,
            ),
            unreadCount: Math.max(0, (current.unreadCount ?? 0) - 1),
          }
        : current,
    )
  }

  async function markRead(id) {
    applyRead(id)
    try {
      await notificationsApi.markRead(id)
      // Under the unread-only filter the row has just left the set it was in.
      if (unreadOnly) refetch(page, true)
    } catch {
      refetch(page, unreadOnly)
    }
  }

  async function markAllRead() {
    setData((current) =>
      current
        ? {
            ...current,
            items: current.items.map((row) => ({ ...row, isRead: true })),
            unreadCount: 0,
          }
        : current,
    )
    try {
      await notificationsApi.markAllRead()
      if (unreadOnly) refetch(1, true)
    } catch {
      refetch(page, unreadOnly)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Notifications</h1>
          <p className="mt-1 text-sm text-slate-500">
            Examination announcements, reminders and released results.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => toggleUnreadOnly(!unreadOnly)}
            aria-pressed={unreadOnly}
            className={cx(unreadOnly && 'border-indigo-300 bg-indigo-50 text-indigo-700')}
          >
            {unreadOnly ? 'Showing unread' : 'Unread only'}
          </Button>
          <Button
            variant="secondary"
            size="sm"
            onClick={markAllRead}
            disabled={unreadCount === 0}
          >
            Mark all read
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader
          title={unreadOnly ? 'Unread' : 'All notifications'}
          subtitle={
            unreadCount > 0
              ? `${unreadCount} unread · newest first`
              : 'Newest first'
          }
        />
        <CardBody>
          {loading && !data && <LoadingState label="Loading notifications…" />}

          {error && (
            <div className="space-y-3">
              <p role="alert" className="text-sm text-rose-600">
                {error.message}
              </p>
              <Button variant="secondary" size="sm" onClick={() => refetch(page, unreadOnly)}>
                Try again
              </Button>
            </div>
          )}

          {!loading && !error && items.length === 0 && (
            <EmptyState
              icon="🔔"
              title={unreadOnly ? 'Nothing unread' : 'No notifications yet'}
              description={
                unreadOnly
                  ? 'You are all caught up.'
                  : 'Examination announcements and reminders appear here as soon as the department publishes them.'
              }
              action={
                unreadOnly ? (
                  <Button variant="secondary" size="sm" onClick={() => toggleUnreadOnly(false)}>
                    Show everything
                  </Button>
                ) : null
              }
            />
          )}

          {items.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {items.map((row) => {
                const meta = metaFor(row.type)
                return (
                  <li
                    key={row.id}
                    className={cx('flex flex-wrap items-start gap-4 py-4', row.isRead && 'opacity-70')}
                  >
                    <span
                      aria-hidden="true"
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-slate-100 text-base"
                    >
                      {meta.icon}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="font-medium text-slate-900">{row.title}</p>
                        <Badge tone={meta.tone}>{meta.label}</Badge>
                        {!row.isRead && (
                          <span aria-label="Unread" className="h-2 w-2 rounded-full bg-indigo-600" />
                        )}
                      </div>
                      <p className="mt-1 text-sm text-slate-600">{row.body}</p>
                      <p className="mt-1.5 text-xs text-slate-400">
                        {formatRelativeTime(row.createdAt)}
                        {row.readAt ? ` · read ${formatRelativeTime(row.readAt)}` : ''}
                      </p>
                    </div>

                    {!row.isRead && (
                      <Button variant="secondary" size="sm" onClick={() => markRead(row.id)}>
                        Mark read
                      </Button>
                    )}
                  </li>
                )
              })}
            </ul>
          )}

          {pagination && pagination.totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4">
              <Button
                variant="secondary"
                size="sm"
                disabled={!pagination.hasPrev || loading}
                onClick={() => goPage(page - 1)}
              >
                Previous
              </Button>
              <span className="text-xs text-slate-500">
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={!pagination.hasNext || loading}
                onClick={() => goPage(page + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  )
}

export default NotificationsInboxPage
