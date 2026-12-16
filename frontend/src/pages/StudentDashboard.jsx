import { Link } from 'react-router-dom'

import { attemptsApi } from '../services/api/attempts.api'
import { resultsApi } from '../services/api/results.api'
import { useApi } from '../hooks/useApi'
import { useAuth } from '../hooks/useAuth'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CardBody,
  EmptyState,
  LoadingState,
  StatCard,
} from '../components/ui'
import { formatDateTime, formatDuration } from '../utils/format'

const STATE_TONE = {
  UPCOMING: 'sky',
  OPEN: 'emerald',
  IN_PROGRESS: 'amber',
  EXPIRED: 'rose',
  COMPLETED: 'indigo',
  CLOSED: 'slate',
}

const STATE_LABEL = {
  UPCOMING: 'Not open yet',
  OPEN: 'Open',
  IN_PROGRESS: 'In progress',
  EXPIRED: 'Time over',
  COMPLETED: 'Submitted',
  CLOSED: 'Window closed',
}

/**
 * Student overview (PRD 8.2): profile, upcoming/active tests, latest results.
 *
 * The counts come from the same derived exam state the examinations page
 * uses, so the two screens can never disagree about what is open.
 */
export function StudentDashboard() {
  useDocumentTitle('Student Dashboard')
  const { user } = useAuth()

  const { data, loading, error, refetch } = useApi(() => attemptsApi.available())
  const results = useApi(() => resultsApi.mine())

  const upcoming = data?.upcoming ?? []
  const active = data?.active ?? []
  const completed = data?.completed ?? []

  // Released results arrive newest-first; the top row is the latest outcome.
  const latest = results.data?.items?.[0] ?? null

  /** Active first — the one thing worth seeing when you land here. */
  const queue = [...active, ...upcoming]

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">
          Hello, {user?.name?.split(' ')[0] || 'Student'}
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {user?.email}
          {user?.semester ? ` · Semester ${user.semester}` : ''}
          {user?.section ? ` · Section ${user.section}` : ''}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Active tests"
          value={loading && !data ? '…' : active.length}
          tone="emerald"
          hint="Available right now"
        />
        <StatCard
          label="Upcoming tests"
          value={loading && !data ? '…' : upcoming.length}
          tone="sky"
          hint="Scheduled examinations"
        />
        <StatCard
          label="Completed"
          value={loading && !data ? '…' : completed.length}
          tone="indigo"
          hint="Attempts submitted"
        />
        <StatCard
          label="Latest result"
          value={latest ? `${latest.percentage}%` : results.loading && !results.data ? '…' : '—'}
          tone="amber"
          hint={latest ? `${latest.title} · ${latest.resultStatus}` : 'After publication'}
        />
      </div>

      <Card>
        <CardHeader
          title="Your next examinations"
          subtitle="Assigned to your semester and section"
        />
        <CardBody>
          {loading && !data && <LoadingState label="Loading your examinations…" />}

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

          {!loading && !error && queue.length === 0 && (
            <EmptyState
              icon="📅"
              title="No examinations scheduled"
              description="Assigned tests will appear here once the department schedules them."
              action={
                <Link to="/student/exams">
                  <Button variant="secondary" size="sm">
                    View all examinations
                  </Button>
                </Link>
              }
            />
          )}

          {queue.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {queue.slice(0, 5).map((exam) => (
                <li key={exam.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-900">{exam.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {formatDateTime(exam.startTime)} · {formatDuration(exam.duration)} ·{' '}
                      {exam.totalMarks} marks
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <Badge tone={STATE_TONE[exam.state] ?? 'slate'}>
                      {STATE_LABEL[exam.state] ?? exam.state}
                    </Badge>
                    <Link to={exam.canStart ? `/student/exams/${exam.id}/attempt` : '/student/exams'}>
                      <Button size="sm" variant={exam.canStart ? 'primary' : 'secondary'}>
                        {exam.state === 'IN_PROGRESS' ? 'Resume' : 'Open'}
                      </Button>
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <p className="text-xs text-slate-400">Signed in as {user?.role}</p>
    </div>
  )
}

export default StudentDashboard
