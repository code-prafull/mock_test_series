import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { examsApi } from '../../services/api/exams.api'
import { http } from '../../services/http'
import { useApi } from '../../hooks/useApi'
import { useAuth } from '../../hooks/useAuth'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { useExamSocket } from '../../hooks/useExamSocket'
import { formatDateTime } from '../../utils/format'
import { ROLES } from '../../constants'
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  Input,
  LoadingState,
  StatCard,
} from '../../components/ui'

const ROW_TONE = {
  IN_PROGRESS: 'emerald',
  SUBMITTED: 'sky',
  EXPIRED: 'amber',
  EVALUATION_PENDING: 'amber',
  EVALUATED: 'indigo',
  NOT_STARTED: 'slate',
}

const ROW_LABEL = {
  IN_PROGRESS: 'Writing',
  SUBMITTED: 'Submitted',
  EXPIRED: 'Expired',
  EVALUATION_PENDING: 'Marking',
  EVALUATED: 'Evaluated',
  NOT_STARTED: 'Not started',
}

/** `mm:ss` — the invigilator reads this as a clock, not a duration. */
function clock(seconds) {
  const value = Math.max(0, Math.floor(seconds))
  const minutes = Math.floor(value / 60)
  return `${String(minutes).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`
}

function monitorPath(role, examId) {
  const base = role === ROLES.HOD ? '/hod/monitoring' : '/faculty/monitoring'
  return examId ? `${base}/${examId}` : base
}

/* ------------------------------------------------------------------ */
/* Exam picker — only papers that are actually running                 */
/* ------------------------------------------------------------------ */

function ExamPicker({ onPick }) {
  const { data, loading, error, refetch } = useApi(() => examsApi.list({ limit: 100 }))

  const running = (data?.items ?? []).filter((exam) =>
    ['LIVE', 'PAUSED'].includes(exam.status),
  )

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Live monitoring</h1>
        <p className="mt-1 text-sm text-slate-500">
          Watch a running examination: who is writing, who has finished, who has gone quiet.
        </p>
      </div>

      <Card>
        <CardHeader title="Running examinations" subtitle="Papers currently open to candidates" />
        <CardBody>
          {loading && !data && <LoadingState label="Loading examinations…" />}

          {error && (
            <div className="space-y-3">
              <p role="alert" className="text-sm text-rose-600">
                {error.message}
              </p>
              <Button variant="secondary" size="sm" onClick={() => refetch()}>
                Try again
              </Button>
            </div>
          )}

          {!loading && !error && running.length === 0 && (
            <EmptyState
              icon="📡"
              title="Nothing is running"
              description="Start an examination from the exams screen and it will appear here for live monitoring."
            />
          )}

          {running.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {running.map((exam) => (
                <li key={exam.id}>
                  <button
                    type="button"
                    onClick={() => onPick(exam.id)}
                    className="flex w-full items-center justify-between gap-3 py-3 text-left transition-colors hover:bg-slate-50"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-slate-900">{exam.title}</span>
                      <span className="mt-0.5 block text-xs text-slate-500">
                        {formatDateTime(exam.startTime)} · {exam.duration} min ·{' '}
                        {(exam.assignedGroups ?? []).length} group
                        {(exam.assignedGroups ?? []).length === 1 ? '' : 's'}
                      </span>
                    </span>
                    <Badge tone={exam.status === 'PAUSED' ? 'amber' : 'emerald'}>{exam.status}</Badge>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Live room                                                           */
/* ------------------------------------------------------------------ */

export function MonitoringPage() {
  const { examId } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()

  useDocumentTitle('Live monitoring')

  const [filters, setFilters] = useState({ status: '', q: '' })

  const params = {}
  if (filters.status) params.status = filters.status
  if (filters.q) params.q = filters.q

  const room = useApi(() => monitoringFetch(examId, params), { immediate: Boolean(examId) })

  const { available, connected, pulse } = useExamSocket(examId, { enabled: Boolean(examId) })

  // Every room event re-reads the snapshot; the socket only says "look again".
  const { refetch } = room
  useEffect(() => {
    if (!pulse) return undefined
    const timer = setTimeout(() => {
      Promise.resolve().then(() => refetch())
    }, 150)
    return () => clearTimeout(timer)
  }, [pulse, refetch])

  // Belt and braces: a slow poll keeps the room honest even if every push is
  // lost, and it is the only thing standing when sockets are switched off.
  useEffect(() => {
    if (!examId) return undefined
    const timer = setInterval(() => {
      Promise.resolve().then(() => refetch())
    }, 30_000)
    return () => clearInterval(timer)
  }, [examId, refetch])

  if (!examId) {
    return <ExamPicker onPick={(id) => navigate(monitorPath(user?.role, id))} />
  }

  const data = room.data
  const summary = data?.summary
  const rows = data?.students ?? []

  function update(patch) {
    const next = { ...filters, ...patch }
    setFilters(next)
    const p = {}
    if (next.status) p.status = next.status
    if (next.q) p.q = next.q
    room.refetch(p)
  }

  // `connected` is only meaningful when sockets are on at all.
  const link = !available ? 'polling' : connected ? 'live' : 'reconnecting'

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            to={monitorPath(user?.role)}
            className="text-sm text-indigo-600 hover:text-indigo-500"
          >
            ← Running examinations
          </Link>
          <h1 className="mt-1 truncate text-xl font-semibold text-slate-900">
            {data?.exam?.title ?? 'Live monitoring'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {data?.exam
              ? `${data.exam.duration} min · ${formatDateTime(data.exam.startTime)} → ${formatDateTime(data.exam.endTime)}`
              : '…'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge tone={data?.exam?.status === 'PAUSED' ? 'amber' : 'emerald'}>
            {data?.exam?.status ?? '…'}
          </Badge>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ${
              link === 'live'
                ? 'bg-emerald-50 text-emerald-700'
                : link === 'polling'
                  ? 'bg-slate-100 text-slate-600'
                  : 'bg-amber-50 text-amber-700'
            }`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                link === 'live' ? 'bg-emerald-500' : link === 'polling' ? 'bg-slate-400' : 'bg-amber-500'
              }`}
            />
            {link === 'live' ? 'Live' : link === 'polling' ? 'Polling' : 'Reconnecting'}
          </span>
        </div>
      </div>

      {/* ---------------- Headline counts ---------------- */}
      <div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <StatCard
          label="Expected"
          value={summary?.expected ?? '…'}
          tone="indigo"
          hint="Assigned candidates"
        />
        <StatCard
          label="Online"
          value={summary?.online ?? 0}
          tone="emerald"
          hint="Paper open now"
        />
        <StatCard
          label="Writing"
          value={summary?.inProgress ?? 0}
          tone="sky"
          hint="Attempt in progress"
        />
        <StatCard
          label="Finished"
          value={(summary?.submitted ?? 0) + (summary?.evaluated ?? 0)}
          tone="amber"
          hint="Submitted or marked"
        />
        <StatCard
          label="Not started"
          value={summary?.notStarted ?? 0}
          tone="slate"
          hint="Have not opened it"
        />
        <StatCard
          label="Expired"
          value={summary?.expired ?? 0}
          tone="rose"
          hint="Ran out of time"
        />
      </div>

      {/* ---------------- Filters ---------------- */}
      <Card>
        <CardBody className="flex flex-wrap items-end gap-3">
          <div className="w-56">
            <Input
              label="Find a candidate"
              placeholder="Name or roll number…"
              value={filters.q}
              onChange={(event) => update({ q: event.target.value })}
            />
          </div>

          <div className="flex items-end gap-2">
            <label className="text-xs text-slate-500" htmlFor="status">
              Status
            </label>
            <select
              id="status"
              className="rounded-lg border border-slate-200 px-2 py-1.5 text-sm"
              value={filters.status}
              onChange={(event) => update({ status: event.target.value })}
            >
              <option value="">All</option>
              {Object.entries(ROW_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="ml-auto flex items-center gap-3">
            <span className="text-xs text-slate-500">
              {data?.generatedAt ? `Updated ${formatDateTime(data.generatedAt)}` : ''}
            </span>
            <Button size="sm" variant="secondary" loading={room.loading} onClick={() => room.refetch()}>
              Refresh
            </Button>
          </div>
        </CardBody>
      </Card>

      {/* ---------------- The room ---------------- */}
      <Card>
        <CardHeader
          title="Candidates"
          subtitle={`${rows.length} shown · live updates arrive as students work`}
        />
        <CardBody>
          {room.loading && !data && <LoadingState label="Opening the room…" />}

          {room.error && (
            <div className="space-y-3">
              <p role="alert" className="text-sm text-rose-600">
                {room.error.message}
              </p>
              <Button variant="secondary" size="sm" onClick={() => room.refetch()}>
                Try again
              </Button>
            </div>
          )}

          {!room.loading && !room.error && rows.length === 0 && (
            <EmptyState
              icon="🔍"
              title="Nobody matches"
              description="Clear the filters to see every assigned candidate."
            />
          )}

          {rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3">Candidate</th>
                    <th className="py-2 pr-3">Group</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 pr-3 text-center">Flags</th>
                    <th className="py-2 pr-3 text-right">Answered</th>
                    <th className="py-2 pr-3 text-right">Time left</th>
                    <th className="py-2 pr-3">Last activity</th>
                    <th className="py-2 text-center">Online</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.studentId} className="border-b border-slate-100 last:border-0">
                      <td className="py-2.5 pr-3">
                        <span className="block font-medium text-slate-900">{row.name}</span>
                        <span className="block text-xs text-slate-500">{row.rollNumber ?? '—'}</span>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">
                        {row.semester ?? '—'}/{row.section ?? '—'}
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge tone={ROW_TONE[row.status] ?? 'slate'}>
                          {ROW_LABEL[row.status] ?? row.status}
                        </Badge>
                      </td>
                      <td className="py-2.5 pr-3 text-center">
                        {row.tabSwitches > 0 ? (
                          <Badge tone={row.tabSwitches >= 3 ? 'rose' : 'amber'}>
                            ⚠ {row.tabSwitches}
                          </Badge>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums text-slate-700">
                        {row.answeredCount}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums">
                        {row.remainingSeconds == null ? (
                          <span className="text-slate-300">—</span>
                        ) : (
                          <span
                            className={
                              row.remainingSeconds < 60 ? 'font-semibold text-rose-600' : 'text-slate-700'
                            }
                          >
                            {clock(row.remainingSeconds)}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-xs text-slate-500">
                        {row.lastActivityAt ? formatDateTime(row.lastActivityAt) : '—'}
                      </td>
                      <td className="py-2.5 text-center">
                        {row.online ? (
                          <span
                            className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-500"
                            aria-label="Online"
                          />
                        ) : (
                          <span
                            className="inline-block h-2.5 w-2.5 rounded-full bg-slate-200"
                            aria-label="Offline"
                          />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      {/* ---------------- What just happened ---------------- */}
      <p className="text-xs text-slate-400">
        Presence and status stream over Socket.IO; counts are re-read from the server after every
        event, so a lost packet can never leave this table wrong.
      </p>
    </div>
  )
}

/**
 * The monitoring snapshot.
 *
 * A plain function rather than a method on `resultsApi` because that module
 * is about released results — an invigilator's room is a different audience
 * with different fields (presence, server clock, last activity).
 */
function monitoringFetch(examId, params) {
  return http.get(`/exams/${examId}/monitoring`, params)
}

export default MonitoringPage
