import { useAuth } from '../hooks/useAuth'
import { useApi } from '../hooks/useApi'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { dashboardApi } from '../services/api/dashboard.api'
import { formatDateTime } from '../utils/format'
import { STATUS_TONE } from '../components/ui/statusTone'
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

/** `EXAM_RESULTS_PUBLISHED` reads as "Results published", not as code. */
const STATUS_LABEL = {
  DRAFT: 'Draft',
  SCHEDULED: 'Scheduled',
  LIVE: 'Live now',
  PAUSED: 'Paused',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  RESULTS_PUBLISHED: 'Results published',
}

/** `QUESTION_IMPORTED` → "Question imported". */
function humanise(action) {
  const words = String(action ?? '').replace(/_/g, ' ').trim()
  return words ? words[0].toUpperCase() + words.slice(1).toLowerCase() : 'Activity'
}

/**
 * HOD overview (PRD 8.2): department-wide counters and recent activity.
 *
 * One request fills the page — the numbers come from the server in a single
 * payload so the cards cannot disagree with each other about "now".
 */
export function HodDashboard() {
  useDocumentTitle('HOD Dashboard')
  const { user } = useAuth()
  const { data, loading, error, refetch } = useApi(() => dashboardApi.overview())

  if (loading && !data) return <LoadingState label="Loading the department overview…" />

  if (error) {
    return (
      <Card>
        <CardBody className="space-y-3 text-center">
          <p role="alert" className="text-sm text-rose-600">
            {error.message}
          </p>
          <Button variant="secondary" size="sm" onClick={refetch}>
            Try again
          </Button>
        </CardBody>
      </Card>
    )
  }

  const exams = data?.exams ?? { total: 0, byStatus: {} }
  const results = data?.results ?? { total: 0, passPercentage: null }
  const statuses = Object.entries(exams.byStatus).sort((a, b) => b[1] - a[1])
  const widest = Math.max(1, ...statuses.map(([, count]) => count))

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Department overview</h1>
        <p className="mt-1 text-sm text-slate-500">
          {user?.name} · {user?.email}
        </p>
      </div>

      {/* ---------------- Counters ---------------- */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Total students"
          value={data?.students?.total ?? 0}
          tone="indigo"
          hint={`${data?.students?.active ?? 0} active`}
        />
        <StatCard
          label="Total faculty"
          value={data?.faculty?.total ?? 0}
          tone="sky"
          hint={`${data?.faculty?.active ?? 0} active · ${data?.faculty?.heads ?? 0} HOD`}
        />
        <StatCard
          label="Examinations"
          value={exams.total}
          tone="amber"
          hint={`${data?.attempts?.inProgress ?? 0} attempt in progress`}
        />
        <StatCard
          label="Pass percentage"
          value={results.passPercentage == null ? '—' : `${results.passPercentage}%`}
          tone="emerald"
          hint={
            results.total === 0
              ? 'No results yet'
              : `${results.passed} of ${results.total} passed · ${results.published} published`
          }
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Question bank" value={data?.questions ?? 0} tone="indigo" hint="Stored questions" />
        <StatCard label="Results held" value={Math.max(0, results.total - results.published)} tone="amber" hint="Awaiting publication" />
        <StatCard label="Students passed" value={results.passed ?? 0} tone="emerald" hint={`${results.failed ?? 0} failed`} />
        <StatCard label="Live attempts" value={data?.attempts?.inProgress ?? 0} tone="sky" hint="Papers being written now" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        {/* ---------------- Examination status ---------------- */}
        <Card>
          <CardHeader title="Examination status" subtitle="Draft · Live · Completed" />
          <CardBody>
            {statuses.length === 0 ? (
              <EmptyState
                icon="📊"
                title="No data yet"
                description="Counters populate once examinations are created."
              />
            ) : (
              <ul className="space-y-3">
                {statuses.map(([status, count]) => (
                  <li key={status}>
                    <div className="mb-1 flex items-center justify-between text-sm">
                      <Badge tone={STATUS_TONE[status] ?? 'slate'}>
                        {STATUS_LABEL[status] ?? status}
                      </Badge>
                      <span className="font-semibold tabular-nums text-slate-800">{count}</span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-2 rounded-full bg-indigo-500 transition-all"
                        style={{ width: `${Math.max(6, (count / widest) * 100)}%` }}
                        aria-hidden="true"
                      />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>

        {/* ---------------- Recent activity ---------------- */}
        <Card>
          <CardHeader title="Recent activity" subtitle="Audit trail of important actions" />
          <CardBody>
            {data?.recentActivity?.length ? (
              <ul className="divide-y divide-slate-100">
                {data.recentActivity.map((entry) => (
                  <li key={entry.id} className="flex items-start justify-between gap-3 py-2.5">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-slate-800">
                        {humanise(entry.action)}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {entry.actorName}
                        {entry.targetType ? ` · ${entry.targetType}` : ''}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs text-slate-400">
                      {entry.createdAt ? formatDateTime(entry.createdAt) : ''}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState
                icon="🧾"
                title="No activity yet"
                description="Logins, exam changes and publications appear here."
              />
            )}
            <p className="mt-3 text-xs text-slate-400">
              Latest eight entries — the full trail lives in Audit logs.
            </p>
          </CardBody>
        </Card>
      </div>
    </div>
  )
}

export default HodDashboard
