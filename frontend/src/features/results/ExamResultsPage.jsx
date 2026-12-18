import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'

import { examsApi } from '../../services/api/exams.api'
import { resultsApi } from '../../services/api/results.api'
import { useApi } from '../../hooks/useApi'
import { useAuth } from '../../hooks/useAuth'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { formatDateTime } from '../../utils/format'
import { describeApiError } from '../../services/apiError'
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

const STATUS_TONE = {
  DRAFT: 'slate',
  SCHEDULED: 'sky',
  LIVE: 'emerald',
  PAUSED: 'amber',
  COMPLETED: 'indigo',
  CANCELLED: 'rose',
  RESULTS_PUBLISHED: 'emerald',
}

function resultsPath(role, examId) {
  const base = role === ROLES.HOD ? '/hod/results' : '/faculty/results'
  return examId ? `${base}/${examId}` : base
}

/** Saves a result document (CSV or PDF) the browser handed us (PRD 8.14). */
function downloadResult(blob, title, extension) {
  const filename = `${title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-results.${extension}`
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

/* ------------------------------------------------------------------ */
/* Exam picker                                                         */
/* ------------------------------------------------------------------ */

function ExamPicker({ onPick }) {
  const { data, loading, error, refetch } = useApi(() => examsApi.list({ limit: 100 }))
  const [query, setQuery] = useState('')

  const exams = (data?.items ?? [])
    // A cancelled examination has no result to show (same rule the student's
    // own result list enforces), so it has no business being in this picker.
    .filter((exam) => exam.status !== 'CANCELLED')
    .filter((exam) => exam.title.toLowerCase().includes(query.trim().toLowerCase()))

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Results</h1>
        <p className="mt-1 text-sm text-slate-500">
          Pick an examination to see its evaluation, rankings and publication controls.
        </p>
      </div>

      <Card>
        <CardHeader title="Examinations" subtitle="Yours to manage" />
        <CardBody className="space-y-4">
          <Input
            label="Search"
            placeholder="Filter by title…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />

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

          {!loading && !error && exams.length === 0 && (
            <EmptyState
              icon="📋"
              title="No examinations"
              description="Create an examination and attach a paper first — results appear once students have sat it."
            />
          )}

          {exams.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {exams.map((exam) => {
                // The examination index returns Mongo's `_id`; a few payloads
                // use the serialised `id`. Picking a row must work with both,
                // otherwise the detail route never receives an exam id.
                const id = exam._id ?? exam.id
                return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => id && onPick(id)}
                    className="flex w-full items-center justify-between gap-3 py-3 text-left transition-colors hover:bg-slate-50"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-slate-900">{exam.title}</span>
                      <span className="mt-0.5 block text-xs text-slate-500">
                        {formatDateTime(exam.startTime)} · {exam.totalMarks} marks ·{' '}
                        {(exam.assignedGroups ?? []).length} group
                        {(exam.assignedGroups ?? []).length === 1 ? '' : 's'}
                      </span>
                    </span>
                    <Badge tone={STATUS_TONE[exam.status] ?? 'slate'}>{exam.status}</Badge>
                  </button>
                </li>
                )
              })}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Report                                                              */
/* ------------------------------------------------------------------ */

export function ExamResultsPage() {
  const { examId } = useParams()
  const navigate = useNavigate()
  const { user } = useAuth()
  const isHod = user?.role === ROLES.HOD

  useDocumentTitle('Results')

  const [filters, setFilters] = useState({ semester: '', section: '' })
  const [busy, setBusy] = useState(null)
  const [flash, setFlash] = useState(null)
  const [failure, setFailure] = useState(null)
  const [showAnalysis, setShowAnalysis] = useState(false)

  const params = {}
  if (filters.semester) params.semester = Number(filters.semester)
  if (filters.section) params.section = filters.section

  const report = useApi(
    (p = params) => resultsApi.listForExam(examId, p),
    { immediate: Boolean(examId) },
  )
  const analysis = useApi(() => resultsApi.analysis(examId), { immediate: false })

  if (!examId) {
    return (
      <ExamPicker onPick={(id) => navigate(resultsPath(user?.role, id))} />
    )
  }

  const data = report.data
  const stats = data?.stats
  const rows = data?.items ?? []
  const exam = data?.exam

  async function run(kind, action, message) {
    setBusy(kind)
    setFailure(null)
    setFlash(null)
    try {
      await action()
      setFlash(message)
      await report.refetch()
    } catch (caught) {
      setFailure(describeApiError(caught, 'That action could not be completed.'))
    } finally {
      setBusy(null)
    }
  }

  function evaluate() {
    return run('evaluate', () => resultsApi.evaluate(examId, { recalculate: true }), 'Results recalculated')
  }

  function publish() {
    return run('publish', () => resultsApi.publish(examId), 'Results published to students')
  }

  function hold() {
    return run('hold', () => resultsApi.hold(examId), 'Results held — students can no longer see them')
  }

  async function exportCsv() {
    setBusy('export')
    setFailure(null)
    setFlash(null)
    try {
      const blob = await resultsApi.exportCsv(examId)
      downloadResult(blob, exam?.title ?? 'examination', 'csv')
      setFlash('Result sheet downloaded')
    } catch (caught) {
      setFailure(describeApiError(caught, 'The result sheet could not be downloaded.'))
    } finally {
      setBusy(null)
    }
  }

  /** One PDF for the whole cohort: summary, marks and PASS/FAIL per student. */
  async function exportPdf() {
    setBusy('exportPdf')
    setFailure(null)
    setFlash(null)
    try {
      const blob = await resultsApi.exportPdf(examId)
      downloadResult(blob, exam?.title ?? 'examination', 'pdf')
      setFlash('Result PDF downloaded')
    } catch (caught) {
      setFailure(describeApiError(caught, 'The result PDF could not be generated.'))
    } finally {
      setBusy(null)
    }
  }

  function toggleAnalysis() {
    setShowAnalysis((open) => {
      if (!open && !analysis.data) analysis.refetch()
      return !open
    })
  }

  const published = stats?.published ?? 0
  const total = stats?.students ?? 0
  const isPublished = published > 0 && published === total && total > 0

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            to={resultsPath(user?.role)}
            className="text-sm text-indigo-600 hover:text-indigo-500"
          >
            ← All examinations
          </Link>
          <h1 className="mt-1 truncate text-xl font-semibold text-slate-900">
            {exam?.title ?? 'Results'}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {exam ? `Pass mark derived from the paper · ${exam.passingMarks} marks` : '…'}
          </p>
        </div>
        <Badge tone={STATUS_TONE[exam?.status] ?? 'slate'}>{exam?.status ?? '…'}</Badge>
      </div>

      {(flash || failure) && (
        <div
          role={failure ? 'alert' : 'status'}
          className={`rounded-lg px-4 py-3 text-sm ${
            failure ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'
          }`}
        >
          {failure ?? flash}
        </div>
      )}

      {/* ---------------- Actions ---------------- */}
      <Card>
        <CardBody className="flex flex-wrap items-end gap-3">
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="secondary"
              loading={busy === 'evaluate'}
              disabled={Boolean(busy)}
              onClick={evaluate}
            >
              Re-evaluate
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={busy === 'export'}
              disabled={Boolean(busy) || total === 0}
              onClick={exportCsv}
            >
              Export CSV
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={busy === 'exportPdf'}
              disabled={Boolean(busy) || total === 0}
              onClick={exportPdf}
            >
              Download PDF
            </Button>
            <Button
              size="sm"
              variant="secondary"
              loading={analysis.loading}
              onClick={toggleAnalysis}
              aria-expanded={showAnalysis}
            >
              {showAnalysis ? 'Hide question analysis' : 'Question analysis'}
            </Button>

            {isHod && (
              <Button
                size="sm"
                variant={isPublished ? 'secondary' : 'primary'}
                loading={busy === 'publish' || busy === 'hold'}
                disabled={Boolean(busy) || total === 0}
                onClick={isPublished ? hold : publish}
              >
                {isPublished ? 'Hold results' : 'Publish results'}
              </Button>
            )}
          </div>

          <div className="ml-auto flex items-center gap-2">
            <label className="text-xs text-slate-500" htmlFor="semester">
              Semester
            </label>
            <select
              id="semester"
              className="rounded-lg border border-slate-200 px-2 py-1.5 text-sm"
              value={filters.semester}
              onChange={(event) => {
                const next = { ...filters, semester: event.target.value }
                setFilters(next)
                const p = {}
                if (next.semester) p.semester = Number(next.semester)
                if (next.section) p.section = next.section
                report.refetch(p)
              }}
            >
              <option value="">All</option>
              {[1, 2, 3, 4, 5, 6, 7, 8].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>

            <label className="text-xs text-slate-500" htmlFor="section">
              Section
            </label>
            <select
              id="section"
              className="rounded-lg border border-slate-200 px-2 py-1.5 text-sm"
              value={filters.section}
              onChange={(event) => {
                const next = { ...filters, section: event.target.value }
                setFilters(next)
                const p = {}
                if (next.semester) p.semester = Number(next.semester)
                if (next.section) p.section = next.section
                report.refetch(p)
              }}
            >
              <option value="">All</option>
              {['A', 'B', 'C', 'D'].map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </div>
        </CardBody>
      </Card>

      {/* ---------------- Statistics (PRD 8.13) ---------------- */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard label="Students" value={stats?.students ?? '…'} tone="indigo" hint="Marked attempts" />
        <StatCard label="Highest" value={stats?.highest ?? '—'} tone="emerald" hint="Top score" />
        <StatCard label="Lowest" value={stats?.lowest ?? '—'} tone="rose" hint="Bottom score" />
        <StatCard label="Average" value={stats?.average ?? '—'} tone="sky" hint="Mean marks" />
        <StatCard
          label="Pass rate"
          value={stats ? `${stats.passPercentage}%` : '…'}
          tone="amber"
          hint={`${stats?.passCount ?? 0} passed · ${stats?.failCount ?? 0} failed`}
        />
      </div>

      {/* ---------------- Results table ---------------- */}
      <Card>
        <CardHeader
          title="Rankings"
          subtitle={`${total} marked · ${published} released to students`}
        />
        <CardBody>
          {report.loading && !data && <LoadingState label="Loading results…" />}

          {report.error && (
            <div className="space-y-3">
              <p role="alert" className="text-sm text-rose-600">
                {report.error.message}
              </p>
              <Button variant="secondary" size="sm" onClick={() => report.refetch(params)}>
                Try again
              </Button>
            </div>
          )}

          {!report.loading && !report.error && rows.length === 0 && (
            <EmptyState
              icon="🏅"
              title="No results yet"
              description="Results appear once students submit their attempts and the paper is evaluated."
            />
          )}

          {rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-xs uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3">Rank</th>
                    <th className="py-2 pr-3">Roll</th>
                    <th className="py-2 pr-3">Student</th>
                    <th className="py-2 pr-3">Group</th>
                    <th className="py-2 pr-3 text-right">Score</th>
                    <th className="py-2 pr-3 text-right">%</th>
                    <th className="py-2 pr-3 text-center">Result</th>
                    <th className="py-2 text-center">Released</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id} className="border-b border-slate-100 last:border-0">
                      <td className="py-2.5 pr-3 font-semibold text-slate-900">{row.rank}</td>
                      <td className="py-2.5 pr-3 text-slate-600">
                        {row.student?.rollNumber ?? '—'}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="block font-medium text-slate-900">
                          {row.student?.name ?? 'Unknown'}
                        </span>
                        <span className="block text-xs text-slate-500">{row.student?.email}</span>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600">
                        {row.student?.semester ?? '—'}/{row.student?.section ?? '—'}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums text-slate-900">
                        {row.obtainedMarks}/{row.totalMarks}
                      </td>
                      <td className="py-2.5 pr-3 text-right tabular-nums text-slate-600">
                        {row.percentage}%
                      </td>
                      <td className="py-2.5 pr-3 text-center">
                        <Badge tone={row.resultStatus === 'PASS' ? 'emerald' : 'rose'}>
                          {row.resultStatus}
                        </Badge>
                      </td>
                      <td className="py-2.5 text-center">
                        {row.publishedAt ? (
                          <Badge tone="indigo">Released</Badge>
                        ) : (
                          <Badge tone="amber">Held</Badge>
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

      {/* ---------------- Question-wise analysis (PRD 8.13) ---------------- */}
      {showAnalysis && (
        <Card>
          <CardHeader
            title="Question-wise response analysis"
            subtitle={`Across ${analysis.data?.students ?? 0} evaluated attempts`}
          />
          <CardBody className="space-y-4">
            {analysis.loading && !analysis.data && <LoadingState label="Analysing responses…" />}

            {analysis.error && (
              <p role="alert" className="text-sm text-rose-600">
                {analysis.error.message}
              </p>
            )}

            {(analysis.data?.questions ?? []).map((question) => (
              <div key={question.questionId} className="rounded-lg border border-slate-200 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="min-w-0 flex-1 text-sm font-medium text-slate-900">
                    {question.number}. {question.text}
                  </p>
                  <div className="flex gap-1.5">
                    <Badge tone="slate">{question.subject}</Badge>
                    <Badge tone="sky">{question.marks} marks</Badge>
                    <Badge tone={question.correctRate >= 60 ? 'emerald' : 'amber'}>
                      {question.correctRate}% correct
                    </Badge>
                  </div>
                </div>

                <ul className="mt-3 space-y-1.5">
                  {question.optionBreakdown.map((option) => (
                    <li key={option.optionId} className="flex items-center gap-2 text-sm">
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                          option.isCorrect ? 'bg-emerald-600 text-white' : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {option.optionId}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-slate-700">{option.text}</span>
                      <span className="w-24 shrink-0 text-right tabular-nums text-slate-500">
                        {option.count} ({option.percentage}%)
                      </span>
                    </li>
                  ))}
                </ul>

                <p className="mt-2 text-xs text-slate-500">
                  {question.answered} answered · {question.incorrect} incorrect ·{' '}
                  {question.unanswered} unanswered
                </p>
              </div>
            ))}
          </CardBody>
        </Card>
      )}
    </div>
  )
}

export default ExamResultsPage
