import { useState } from 'react'

import { studentsApi } from '../../services/api/students.api'
import { useApi } from '../../hooks/useApi'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { formatDateTime } from '../../utils/format'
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
const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8]

const EMPTY_FILTERS = { q: '', semester: '', section: '' }

/**
 * The faculty "My Students" screen — deliberately read-only.
 *
 * The backend scopes this to the caller's own department (the account model
 * has no finer-grained teaching assignment) and forces `isActive`, so a
 * request from here can never name another department's cohort. There are
 * no create, edit or delete controls because none of those routes are open
 * to this role: rendering a button that would 403 is worse than not
 * rendering it at all.
 */
export function MyStudentsPage() {
  useDocumentTitle('My students')

  const [draft, setDraft] = useState(EMPTY_FILTERS)
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [page, setPage] = useState(1)

  const { data, loading, error, refetch } = useApi(() =>
    studentsApi.mine({ ...filters, page, limit: PAGE_SIZE }),
  )

  const items = data?.items ?? []
  const pagination = data?.pagination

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
      <div>
        <h1 className="text-xl font-semibold text-slate-900">My students</h1>
        <p className="mt-1 text-sm text-slate-500">
          Students in your department. Account changes are made by the HOD.
        </p>
      </div>

      {/* ---------------- Filters ---------------- */}
      <Card>
        <CardBody>
          <form onSubmit={apply} className="flex flex-wrap items-end gap-3">
            <div className="w-full sm:w-64">
              <Input
                label="Search"
                placeholder="Name, email or roll number"
                value={draft.q}
                onChange={(event) => setDraft({ ...draft, q: event.target.value })}
              />
            </div>

            <div className="w-full sm:w-36">
              <label htmlFor="mySem" className="mb-1.5 block text-sm font-medium text-slate-700">
                Semester
              </label>
              <select
                id="mySem"
                value={draft.semester}
                onChange={(event) => setDraft({ ...draft, semester: event.target.value })}
                className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500"
              >
                <option value="">All</option>
                {SEMESTERS.map((n) => (
                  <option key={n} value={n}>
                    Semester {n}
                  </option>
                ))}
              </select>
            </div>

            <div className="w-full sm:w-28">
              <Input
                label="Section"
                placeholder="A"
                value={draft.section}
                onChange={(event) => setDraft({ ...draft, section: event.target.value })}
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
      {loading && !items.length && <LoadingState label="Loading your students…" />}

      {error && (
        <Card>
          <CardBody>
            <div className="space-y-3">
              <p role="alert" className="text-sm text-rose-600">
                {error.message}
              </p>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => refetch({ ...filters, page, limit: PAGE_SIZE })}
              >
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
              icon="🎓"
              title={hasFilters ? 'No matching students' : 'No students in your department'}
              description={
                hasFilters
                  ? 'No students match these filters.'
                  : 'Students appear here once the HOD assigns them to your department.'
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
            title="Class list"
            subtitle={`${pagination?.total ?? items.length} active ${
              (pagination?.total ?? items.length) === 1 ? 'student' : 'students'
            }`}
          />
          <CardBody>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-xs uppercase tracking-wide text-slate-400">
                    <th className="py-2 pr-4 font-medium">Student</th>
                    <th className="py-2 pr-4 font-medium">Roll no.</th>
                    <th className="py-2 pr-4 font-medium">Class</th>
                    <th className="py-2 pr-4 font-medium">Status</th>
                    <th className="py-2 pr-4 font-medium">Last seen</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((student) => (
                    <tr key={student.id}>
                      <td className="py-3 pr-4">
                        <p className="font-medium text-slate-900">{student.name}</p>
                        <p className="text-xs text-slate-500">{student.email}</p>
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs text-slate-600">
                        {student.rollNumber ?? '—'}
                      </td>
                      <td className="py-3 pr-4 text-slate-600">
                        {student.department ?? '—'} · Sem {student.semester ?? '—'} ·{' '}
                        {student.section ?? '—'}
                      </td>
                      <td className="py-3 pr-4">
                        <Badge tone={student.isActive ? 'emerald' : 'rose'}>
                          {student.isActive ? 'Active' : 'Deactivated'}
                        </Badge>
                      </td>
                      <td className="py-3 pr-4 text-xs text-slate-400">
                        {student.lastLoginAt ? formatDateTime(student.lastLoginAt) : 'Never'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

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
      )}
    </div>
  )
}

export default MyStudentsPage
