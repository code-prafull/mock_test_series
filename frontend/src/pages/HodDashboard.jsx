import { useAuth } from '../hooks/useAuth'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { StatCard, Card, CardHeader, CardBody, EmptyState } from '../components/ui'

/** HOD overview (PRD 8.2): department-wide counters and recent activity. */
export function HodDashboard() {
  useDocumentTitle('HOD Dashboard')
  const { user } = useAuth()

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">
          Department overview
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          {user?.name} · {user?.email}
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Total students" value="—" tone="indigo" hint="Active accounts" />
        <StatCard label="Total faculty" value="—" tone="sky" hint="Active accounts" />
        <StatCard label="Examinations" value="—" tone="amber" hint="All time" />
        <StatCard label="Pass percentage" value="—" tone="emerald" hint="Across published results" />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="Examination status" subtitle="Draft · Live · Completed" />
          <CardBody>
            <EmptyState icon="📊" title="No data yet" description="Counters populate once examinations are created." />
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Recent activity" subtitle="Audit trail of important actions" />
          <CardBody>
            <EmptyState icon="🧾" title="No activity yet" description="Logins, exam changes and publications appear here." />
          </CardBody>
        </Card>
      </div>
    </div>
  )
}

export default HodDashboard
