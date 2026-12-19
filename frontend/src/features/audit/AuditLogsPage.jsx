import { useState } from 'react'

import { auditApi } from '../../services/api/audit.api'
import { useApi } from '../../hooks/useApi'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { formatDateTime } from '../../utils/format'
import { cx } from '../../utils/cx'
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Input,
  LoadingState,
} from '../../components/ui'

const PAGE_SIZE = 25

/** Every targetType the backend writes today, for the filter menu. */
const TARGET_TYPES = [
  ['exam', 'Examination'],
  ['attempt', 'Attempt'],
  ['user', 'Account'],
  ['question', 'Question'],
  ['question_bank', 'Question bank'],
  ['department', 'Department'],
  ['result', 'Result'],
]

/**
 * Colour by family so the eye can pick a class of event out of a long list
 * without reading each label. Every value is a tone `Badge` actually
 * defines — an unknown tone silently renders with no background at all.
 * Anything unrecognised stays neutral rather than guessing.
 */
const FAMILY = [
  [/^EXAM_/, 'indigo'],
  [/^ATTEMPT_/, 'amber'],
  [/^RESULT_/, 'emerald'],
  [/^(STUDENT|FACULTY|USER)_/, 'sky'],
  [/^(LOGIN|LOGOUT|REGISTERED|PASSWORD|REFRESH)/, 'slate'],
  [/^QUESTION_/, 'rose'],
  [/^DEPARTMENT_/, 'slate'],
]

function toneFor(action) {
  const match = FAMILY.find(([pattern]) => pattern.test(action ?? ''))
  return match ? match[1] : 'slate'
}

/** Human label: EXAM_PUBLISHED → "Exam published". */
function labelFor(action) {
  return (action ?? '')
    .toLowerCase()
    .split('_')
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
}

const EMPTY_FILTERS = { q: '', action: '', targetType: '', from: '', to: '' }

/**
 * PRD 8.16 — the activity trail, HOD only.
 *
 * Read-only by design: there is nothing here that mutates a row, and the
 * backend rejects the whole route for any other role.
 *
 * Filters are held in state and applied on submit rather than on every
 * keystroke — a search box that fires a request per character is wasteful
 * against an endpoint that is never urgent.
 */
export function AuditLogsPage() {
  useDocumentTitle('Audit logs')

  const [draft, setDraft] = useState(EMPTY_FILTERS)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [page, setPage] = useState(1)

  const { data, loading, error, refetch } = useApi(() =>
    auditApi.list({ ...filters, page, limit: PAGE_SIZE }),
  )

  // The action menu comes from the log itself, so it never drifts out of
  // sync with what the server actually records.
  const { data: known } = useApi(() => auditApi.actions())

  const items = data?.items ?? []
  const pagination = data?.pagination
  const actions = known?.actions ?? []

  function apply(event) {
    event.preventDefault()
    setFilters(draft)
    setPage(1)
    refetch({ ...draft, page: 1, limit: PAGE_SIZE })
  }

  function clear() {
    setDraft(EMPTY_FILTERS)
    setFilters(EMPTY_FILTERS)
    setPage(1)
    refetch({ ...EMPTY_FILTERS, page: 1, limit: PAGE_SIZE })
  }

  function goPage(next) {
    setPage(next)
    refetch({ ...filters, page: next, limit: PAGE_SIZE })
  }

  const hasFilters = Object.values(filters).some(Boolean)

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Audit logs</h1>
          <p className="mt-1 text-sm text-slate-500">
            Every important action recorded by the system — logins, examination
            lifecycle changes, submissions and result releases.
          </p>
        </div>
        {/* Retention is a property of this log, not of the dashboard. */}
        <Badge tone="slate">Last 7 days only</Badge>
      </div>

      {/* ---------------- Filters ---------------- */}
      <Card>
        <CardBody>
          <form onSubmit={apply} className="flex flex-wrap items-end gap-3">
            <div className="w-full sm:w-64">
              <Input
                label="Search"
                placeholder="Action, target or title…"
                value={draft.q}
                onChange={(event) => setDraft({ ...draft, q: event.target.value })}
              />
            </div>

            <div className="w-full sm:w-56">
              <label htmlFor="auditAction" className="mb-1.5 block text-sm font-medium text-slate-700">
                Action
              </label>
              <select
                id="auditAction"
                value={draft.action}
                onChange={(event) => setDraft({ ...draft, action: event.target.value })}
                className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">All actions</option>
                {actions.map((action) => (
                  <option key={action} value={action}>
                    {action}
                  </option>
                ))}
              </select>
            </div>

            <div className="w-full sm:w-48">
              <label
                htmlFor="auditTarget"
                className="mb-1.5 block text-sm font-medium text-slate-700"
              >
                Target
              </label>
              <select
                id="auditTarget"
                value={draft.targetType}
                onChange={(event) => setDraft({ ...draft, targetType: event.target.value })}
                className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">All targets</option>
                {TARGET_TYPES.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div className="w-full sm:w-44">
              <label htmlFor="auditFrom" className="mb-1.5 block text-sm font-medium text-slate-700">
                From
              </label>
              <input
                id="auditFrom"
                type="date"
                value={draft.from}
                onChange={(event) => setDraft({ ...draft, from: event.target.value })}
                className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="w-full sm:w-44">
              <label htmlFor="auditTo" className="mb-1.5 block text-sm font-medium text-slate-700">
                To
              </label>
              <input
                id="auditTo"
                type="date"
                value={draft.to}
                onChange={(event) => setDraft({ ...draft, to: event.target.value })}
                className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <Button type="submit" variant="secondary">
              Apply
            </Button>
            {hasFilters && (
              <Button type="button" variant="ghost" onClick={clear}>
                Clear
              </Button>
            )}
          </form>
        </CardBody>
      </Card>

      {/* ---------------- List ---------------- */}
      {loading && !items.length && <LoadingState label="Loading audit log…" />}

      {error && (
        <Card>
          <CardBody>
            <div className="space-y-3">
              <p role="alert" className="text-sm text-rose-600">
                {error.message}
              </p>
              <Button variant="secondary" size="sm" onClick={() => refetch({ ...filters, page, limit: PAGE_SIZE })}>
                Try again
              </Button>
            </div>
          </CardBody>
        </Card>
      )}

      {!loading && !error && items.length === 0 && (
        <Card>
          <CardBody>
            <EmptyState
              icon="🧾"
              title={hasFilters ? 'No matching activity' : 'Nothing recorded yet'}
              description={
                hasFilters
                  ? 'No audit rows match these filters. Widen the date range or clear them.'
                  : 'Actions appear here as soon as somebody signs in or changes an examination.'
              }
              action={
                hasFilters ? (
                  <Button variant="secondary" size="sm" onClick={clear}>
                    Clear filters
                  </Button>
                ) : null
              }
            />
          </CardBody>
        </Card>
      )}

      {items.length > 0 && (
        <Card>
          <CardHeader
            title="Activity"
            subtitle={`${pagination?.total ?? items.length} recorded ${pagination?.total === 1 ? 'entry' : 'entries'} · newest first`}
          />
          <CardBody>
            <ul className="divide-y divide-slate-100">
              {items.map((row) => (
                <li key={row.id} className="flex flex-wrap items-start gap-4 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={toneFor(row.action)}>{labelFor(row.action)}</Badge>
                      {row.targetType && (
                        <span className="text-xs text-slate-400">
                          on {row.targetType}
                          {row.targetId ? ` · ${row.targetId}` : ''}
                        </span>
                      )}
                    </div>

                    <p className="mt-1.5 text-sm text-slate-700">
                      {row.actorName ?? 'Unknown actor'}
                      <span className="text-slate-400">
                        {' '}
                        · {row.actorRole ?? '—'}
                        {row.actorEmail ? ` · ${row.actorEmail}` : ''}
                      </span>
                    </p>

                    {row.metadata?.title && (
                      <p className="mt-1 text-sm text-slate-500">{row.metadata.title}</p>
                    )}

                    {Object.keys(row.metadata ?? {}).length > 0 && (
                      <details className="mt-1.5">
                        <summary className="cursor-pointer text-xs text-slate-400 hover:text-slate-600">
                          Details
                        </summary>
                        <pre className="mt-1.5 overflow-x-auto rounded-lg bg-slate-50 p-2 text-xs text-slate-600">
                          {JSON.stringify(row.metadata, null, 2)}
                        </pre>
                      </details>
                    )}
                  </div>

                  <div className="shrink-0 text-right text-xs text-slate-400">
                    <time dateTime={row.createdAt ?? undefined}>{formatDateTime(row.createdAt)}</time>
                    {row.ip && <p className="mt-1">{row.ip}</p>}
                  </div>
                </li>
              ))}
            </ul>

            {pagination && pagination.totalPages > 1 && (
              <div className={cx('mt-4 flex items-center justify-between border-t border-slate-100 pt-4')}>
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
      )}
    </div>
  )
}

export default AuditLogsPage
