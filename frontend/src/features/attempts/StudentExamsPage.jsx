import { useNavigate } from 'react-router-dom'

import { attemptsApi } from '../../services/api/attempts.api'
import { useApi } from '../../hooks/useApi'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import {
  Badge,
  Button,
  Card,
  CardBody,
  EmptyState,
  LoadingState,
  StatCard,
} from '../../components/ui'
import { formatDateTime, formatDuration } from '../../utils/format'

/** Derived exam state — see attempt.service.js `listMyExams`. */
const STATE_META = {
  UPCOMING: { label: 'Not open yet', tone: 'sky' },
  OPEN: { label: 'Open', tone: 'emerald' },
  IN_PROGRESS: { label: 'In progress', tone: 'amber' },
  EXPIRED: { label: 'Time over', tone: 'rose' },
  COMPLETED: { label: 'Submitted', tone: 'indigo' },
  CLOSED: { label: 'Window closed', tone: 'slate' },
}

const SECTIONS = [
  {
    key: 'active',
    title: 'Active now',
    hint: 'Examinations you can enter or resume.',
    empty: 'No examination is open to you right now.',
    icon: '⏳',
  },
  {
    key: 'upcoming',
    title: 'Upcoming',
    hint: 'Scheduled tests you have not sat yet.',
    empty: 'Nothing scheduled yet.',
    icon: '🗓',
  },
  {
    key: 'completed',
    title: 'Completed',
    hint: 'Examinations you have finished.',
    empty: 'No completed examinations yet.',
    icon: '✅',
  },
]

/** The one action a student can take from a card. */
function actionFor(state) {
  if (state === 'IN_PROGRESS') return { label: 'Resume examination', enabled: true }
  if (state === 'OPEN') return { label: 'Start examination', enabled: true }
  return { label: 'Not available', enabled: false }
}

function ExamCard({ exam, onOpen }) {
  const meta = STATE_META[exam.state] ?? STATE_META.CLOSED
  const action = actionFor(exam.state)
  const attempt = exam.attempt

  return (
    <Card className="flex h-full flex-col">
      <CardBody className="flex flex-1 flex-col gap-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-semibold text-slate-900">{exam.title}</h3>
            <p className="mt-0.5 text-xs text-slate-500">
              {formatDuration(exam.duration)} · {exam.totalMarks} marks · pass {exam.passingMarks}
            </p>
          </div>
          <Badge tone={meta.tone}>{meta.label}</Badge>
        </div>

        <dl className="space-y-1 text-sm text-slate-600">
          <div className="flex justify-between gap-3">
            <dt className="text-slate-500">Opens</dt>
            <dd className="text-right">{formatDateTime(exam.startTime)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-slate-500">Closes</dt>
            <dd className="text-right">{formatDateTime(exam.endTime)}</dd>
          </div>
          {attempt && (
            <div className="flex justify-between gap-3">
              <dt className="text-slate-500">Your answers saved</dt>
              <dd className="text-right">{attempt.answeredCount ?? 0}</dd>
            </div>
          )}
        </dl>

        {exam.description && (
          <p className="line-clamp-2 text-sm text-slate-500">{exam.description}</p>
        )}

        <div className="mt-auto">
          <Button
            className="w-full"
            disabled={!action.enabled}
            onClick={() => onOpen(exam)}
            title={action.enabled ? undefined : `This examination is ${meta.label.toLowerCase()}`}
          >
            {action.label}
          </Button>
        </div>
      </CardBody>
    </Card>
  )
}

/**
 * Student examination dashboard (PRD 8.2) — upcoming, active and completed
 * tests assigned to this semester and section.
 */
export function StudentExamsPage() {
  useDocumentTitle('Examinations')
  const navigate = useNavigate()

  const { data, loading, error, refetch } = useApi(() => attemptsApi.available())

  const upcoming = data?.upcoming ?? []
  const active = data?.active ?? []
  const completed = data?.completed ?? []

  function open(exam) {
    if (!exam.canStart) return
    navigate(`/student/exams/${exam.id}/attempt`)
  }

  if (loading && !data) return <LoadingState label="Loading your examinations…" />

  if (error) {
    return (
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
    )
  }

  const total = upcoming.length + active.length + completed.length

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Examinations</h1>
        <p className="mt-1 text-sm text-slate-500">
          Tests assigned to your semester and section. Your work is saved as you go.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Active" value={active.length} tone="amber" hint="Open or in progress" />
        <StatCard label="Upcoming" value={upcoming.length} tone="sky" hint="Not started yet" />
        <StatCard label="Completed" value={completed.length} tone="indigo" hint="Submitted" />
      </div>

      {total === 0 && (
        <EmptyState
          icon="📋"
          title="No examinations yet"
          description="When your department schedules a test for your section, it will appear here."
          action={
            <Button variant="secondary" onClick={() => refetch()}>
              Refresh
            </Button>
          }
        />
      )}

      {SECTIONS.map((section) => {
        const items = data?.[section.key] ?? []
        if (items.length === 0) return null

        return (
          <section key={section.key} className="space-y-3">
            <div className="flex items-baseline gap-2">
              <h2 className="text-sm font-semibold uppercase tracking-wide text-slate-600">
                {section.icon} {section.title}
              </h2>
              <span className="text-xs text-slate-400">{section.hint}</span>
            </div>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {items.map((exam) => (
                <ExamCard key={exam.id} exam={exam} onOpen={open} />
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}

export default StudentExamsPage
