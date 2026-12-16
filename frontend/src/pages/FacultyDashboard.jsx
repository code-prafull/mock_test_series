import { useAuth } from '../hooks/useAuth'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { StatCard, Card, CardHeader, CardBody, EmptyState } from '../components/ui'

/** Faculty overview (PRD 8.2): assigned exams, question banks, participation. */
export function FacultyDashboard() {
  useDocumentTitle('Faculty Dashboard')
  const { user } = useAuth()

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">
          Welcome, {user?.name || 'Faculty'}
        </h1>
        <p className="mt-1 text-sm text-slate-500">{user?.email}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Assigned exams" value="—" tone="indigo" hint="Created or co-owned" />
        <StatCard label="Question bank" value="—" tone="sky" hint="MCQs available" />
        <StatCard label="Upcoming tests" value="—" tone="amber" hint="Scheduled" />
        <StatCard label="Active exams" value="—" tone="emerald" hint="Running now" />
      </div>

      <Card>
        <CardHeader title="My examinations" subtitle="Exams assigned to you" />
        <CardBody>
          <EmptyState
            icon="📋"
            title="No examinations yet"
            description="Create a question paper first, then schedule it as an examination."
          />
        </CardBody>
      </Card>
    </div>
  )
}

export default FacultyDashboard
