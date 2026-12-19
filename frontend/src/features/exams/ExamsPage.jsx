import { useState } from 'react'
import { useNavigate } from 'react-router-dom'

import { examsApi } from '../../services/api/exams.api'
import { useApi } from '../../hooks/useApi'
import { useAuth } from '../../hooks/useAuth'
import { useToast } from '../../hooks/useToast'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import {
  Badge,
  Button,
  Card,
  CardBody,
  EmptyState,
  Input,
  LoadingState,
  StatCard,
} from '../../components/ui'
import { STATUS_TONE } from '../../components/ui/statusTone'
import { formatDateTime, formatDuration } from '../../utils/format'
import { describeApiError } from '../../services/apiError'
import { ExamForm } from './ExamForm'
import { ACTIONS, availableActions, isEditable } from './lifecycle'

const STATUS_FILTERS = ['ALL', 'DRAFT', 'SCHEDULED', 'LIVE', 'PAUSED', 'COMPLETED', 'CANCELLED']

const TITLES = {
  HOD: {
    title: 'All examinations',
    subtitle: 'Create, schedule and control every department examination.',
    doc: 'Examinations',
  },
  FACULTY: {
    title: 'My examinations',
    subtitle: 'Examinations you created or were assigned to.',
    doc: 'My examinations',
  },
}

const TH = 'px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-slate-500'
const TD = 'px-4 py-3 align-top text-sm text-slate-700'

function groupsLabel(groups) {
  if (!groups?.length) return '—'
  return groups.map((g) => `Sem ${g.semester} · ${g.section}`).join(', ')
}

export function ExamsPage() {
  const { role, user } = useAuth()
  const toast = useToast()
  const navigate = useNavigate()
  const copy = TITLES[role] ?? TITLES.FACULTY
  useDocumentTitle(copy.doc)

  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState({ status: 'ALL', q: '', page: 1 })

  const { data, loading, error, refetch } = useApi(
    (f = filters) =>
      examsApi.list({
        status: f.status === 'ALL' ? undefined : f.status,
        q: f.q || undefined,
        page: f.page,
        limit: 20,
      }),
  )

  /** Applies a filter patch immediately, so the fetch sees the new values. */
  function update(patch) {
    const next = { ...filters, ...patch }
    setFilters(next)
    refetch(next)
  }

  function clearFilters() {
    setQuery('')
    const next = { status: 'ALL', q: '', page: 1 }
    setFilters(next)
    refetch(next)
  }

  const items = data?.items ?? []
  const pagination = data?.pagination

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [busyId, setBusyId] = useState(null)

  function openCreate() {
    setEditing(null)
    setFormOpen(true)
  }

  function openEdit(exam) {
    setEditing(exam)
    setFormOpen(true)
  }

  async function runAction(exam, verb) {
    if (verb === 'cancel' && !window.confirm(`Cancel "${exam.title}"? Students will see it as cancelled.`)) {
      return
    }

    let reason
    if (verb === 'terminate') {
      reason = window.prompt('Why is this examination being terminated? (recorded in the audit log)')
      if (!reason || reason.trim().length < 3) return
    }

    setBusyId(`${exam._id}:${verb}`)
    try {
      if (verb === 'terminate') await examsApi.terminate(exam._id, reason.trim())
      else await examsApi[verb](exam._id)

      toast.success(`${ACTIONS[verb].label} — "${exam.title}"`)
      await refetch()
    } catch (caught) {
      toast.error(describeApiError(caught, 'The action failed'))
    } finally {
      setBusyId(null)
    }
  }

  const counts = items.reduce((acc, exam) => {
    acc[exam.status] = (acc[exam.status] ?? 0) + 1
    return acc
  }, {})

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">{copy.title}</h1>
          <p className="mt-1 text-sm text-slate-500">{copy.subtitle}</p>
        </div>
        <Button onClick={openCreate}>+ New examination</Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Draft" value={counts.DRAFT ?? 0} tone="slate" hint="Not yet published" />
        <StatCard label="Scheduled" value={counts.SCHEDULED ?? 0} tone="sky" hint="Waiting to start" />
        <StatCard label="Live" value={counts.LIVE ?? 0} tone="emerald" hint="Running now" />
        <StatCard
          label="Completed"
          value={(counts.COMPLETED ?? 0) + (counts.RESULTS_PUBLISHED ?? 0)}
          tone="indigo"
          hint="Closed"
        />
      </div>

      {/* ---------------- Filters ---------------- */}
      <Card>
        <CardBody>
          <form
            className="flex flex-wrap items-end gap-3"
            onSubmit={(event) => {
              event.preventDefault()
              update({ q: query.trim(), page: 1 })
            }}
          >
            <div className="w-full sm:w-64">
              <Input
                label="Search by title"
                placeholder="Data Structures…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>

            <div className="w-full sm:w-48">
              <label htmlFor="statusFilter" className="mb-1.5 block text-sm font-medium text-slate-700">
                Status
              </label>
              <select
                id="statusFilter"
                value={filters.status}
                onChange={(event) => update({ status: event.target.value, page: 1 })}
                className="h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500"
              >
                {STATUS_FILTERS.map((s) => (
                  <option key={s} value={s}>
                    {s === 'ALL' ? 'All statuses' : s}
                  </option>
                ))}
              </select>
            </div>

            <Button type="submit" variant="secondary">
              Apply
            </Button>
          </form>
        </CardBody>
      </Card>

      {/* ---------------- List ---------------- */}
      {loading && !data && <LoadingState label="Loading examinations…" />}

      {error && (
        <Card>
          <CardBody>
            <p role="alert" className="text-sm text-rose-600">
              {error.message}
            </p>
            <Button variant="secondary" size="sm" className="mt-3" onClick={() => refetch()}>
              Try again
            </Button>
          </CardBody>
        </Card>
      )}

      {!loading && !error && items.length === 0 && (
        <EmptyState
          icon="📝"
          title="No examinations found"
          description={
            filters.q || filters.status !== 'ALL'
              ? 'Try clearing the filters.'
              : 'Create your first examination to get started.'
          }
          action={
            filters.q || filters.status !== 'ALL' ? (
              <Button variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : (
              <Button onClick={openCreate}>New examination</Button>
            )
          }
        />
      )}

      {items.length > 0 && (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-100">
              <thead className="bg-slate-50">
                <tr>
                  <th className={TH}>Examination</th>
                  <th className={TH}>Students</th>
                  <th className={TH}>Schedule</th>
                  <th className={TH}>Duration</th>
                  <th className={TH}>Marks</th>
                  <th className={TH}>Status</th>
                  <th className={`${TH} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((exam) => (
                  <tr key={exam._id} className="hover:bg-slate-50/60">
                    <td className={TD}>
                      <p className="font-medium text-slate-900">{exam.title}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Created by{' '}
                        {String(exam.createdBy) === String(user?.id ?? user?._id)
                          ? 'you'
                          : 'another faculty member'}
                      </p>
                    </td>
                    <td className={TD}>{groupsLabel(exam.assignedGroups)}</td>
                    <td className={TD}>
                      <span className="block">{formatDateTime(exam.startTime)}</span>
                      <span className="block text-xs text-slate-500">
                        → {formatDateTime(exam.endTime)}
                      </span>
                    </td>
                    <td className={TD}>{formatDuration(exam.duration)}</td>
                    <td className={TD}>
                      {exam.totalMarks}
                      <span className="text-slate-400"> / pass {exam.passingMarks}</span>
                      {exam.negativeMarkingEnabled && (
                        <span className="block text-xs text-rose-500">
                          −{exam.negativeMarks} negative
                        </span>
                      )}
                    </td>
                    <td className={TD}>
                      <Badge tone={STATUS_TONE[exam.status] ?? 'slate'}>{exam.status}</Badge>
                    </td>
                    <td className={`${TD} text-right`}>
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <Button
                          variant="secondary"
                          size="sm"
                          title="Build the question paper for this examination"
                          onClick={() => navigate(`/${role.toLowerCase()}/exams/${exam._id}/paper`)}
                        >
                          Paper
                        </Button>
                        {isEditable(exam.status) && (
                          <Button variant="secondary" size="sm" onClick={() => openEdit(exam)}>
                            Edit
                          </Button>
                        )}
                        {availableActions(exam.status, role).map((verb) => (
                          <Button
                            key={verb}
                            variant={ACTIONS[verb].tone}
                            size="sm"
                            title={ACTIONS[verb].hint}
                            loading={busyId === `${exam._id}:${verb}`}
                            disabled={busyId !== null && busyId !== `${exam._id}:${verb}`}
                            onClick={() => runAction(exam, verb)}
                          >
                            {ACTIONS[verb].label}
                          </Button>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {pagination && pagination.totalPages > 1 && (
        <div className="flex items-center justify-between">
          <p className="text-sm text-slate-500">
            Page {pagination.page} of {pagination.totalPages} · {pagination.total} total
          </p>
          <div className="flex gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={!pagination.hasPrev}
              onClick={() => update({ page: filters.page - 1 })}
            >
              Previous
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={!pagination.hasNext}
              onClick={() => update({ page: filters.page + 1 })}
            >
              Next
            </Button>
          </div>
        </div>
      )}

      <ExamForm
        open={formOpen}
        exam={editing}
        role={role}
        onClose={() => setFormOpen(false)}
        onSaved={(saved, report) => {
          setFormOpen(false)
          refetch()

          if (editing) {
            toast.success('Examination updated')
            return
          }

          // Creation and the question import are reported separately: a file
          // that failed must not look like a success.
          if (report?.error) {
            toast.error(`Examination created — but ${report.error}`)
          } else if (report?.created) {
            // `failed` is an array from the import endpoint (a plain number on
            // the error report), so count whichever shape arrives.
            const failedCount = Array.isArray(report.failed) ? report.failed.length : report.failed ?? 0
            const skipped = failedCount > 0 ? ` · ${failedCount} skipped` : ''
            toast.success(
              `Examination created — ${report.created} question${report.created === 1 ? '' : 's'} added${skipped}`,
            )
          } else {
            toast.success('Draft created — now add the questions')
          }

          // A draft without a paper cannot be sat, so creation lands the user
          // on the builder instead of leaving them to find it again.
          const id = saved?._id ?? saved?.id
          if (id) navigate(`/${role.toLowerCase()}/exams/${id}/paper`)
        }}
      />
    </div>
  )
}

export default ExamsPage
