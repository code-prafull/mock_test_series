import { useState } from 'react'

import { resultsApi } from '../../services/api/results.api'
import { useApi } from '../../hooks/useApi'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import { formatDateTime } from '../../utils/format'
import { describeApiError } from '../../services/apiError'
import {
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  EmptyState,
  LoadingState,
  Modal,
  StatCard,
} from '../../components/ui'

const STATUS_TONE = { PASS: 'emerald', FAIL: 'rose' }

function scoreTone(percentage) {
  if (percentage >= 60) return 'emerald'
  if (percentage >= 35) return 'sky'
  return 'amber'
}

/**
 * Published results for the signed-in student (PRD 8.13).
 *
 * Everything here is scoped to `me` by the backend — there is no way to read
 * another student's result even by guessing an id — and only results the HOD
 * has actually released are returned at all.
 */
export function StudentResultsPage() {
  useDocumentTitle('Results')

  const { data, loading, error, refetch } = useApi(() => resultsApi.mine())

  const [selected, setSelected] = useState(null)
  const [detail, setDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [detailError, setDetailError] = useState(null)

  const items = data?.items ?? []

  const average = items.length
    ? Math.round((items.reduce((sum, row) => sum + row.percentage, 0) / items.length) * 100) / 100
    : null
  const best = items.length ? Math.max(...items.map((row) => row.percentage)) : null
  const passes = items.filter((row) => row.resultStatus === 'PASS').length

  async function open(resultId) {
    setSelected(resultId)
    setDetail(null)
    setDetailError(null)
    setDetailLoading(true)
    try {
      setDetail(await resultsApi.get(resultId))
    } catch (caught) {
      setDetailError(describeApiError(caught, 'Could not load this result.'))
    } finally {
      setDetailLoading(false)
    }
  }

  function close() {
    setSelected(null)
    setDetail(null)
    setDetailError(null)
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">Results</h1>
        <p className="mt-1 text-sm text-slate-500">
          Released only after the department publishes them.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Results released"
          value={loading && !data ? '…' : items.length}
          tone="indigo"
          hint="Published to you"
        />
        <StatCard
          label="Average"
          value={average == null ? '—' : `${average}%`}
          tone="sky"
          hint="Across released results"
        />
        <StatCard label="Best" value={best == null ? '—' : `${best}%`} tone="emerald" hint="Highest percentage" />
        <StatCard
          label="Passed"
          value={loading && !data ? '…' : `${passes}/${items.length}`}
          tone="amber"
          hint="At or above the pass mark"
        />
      </div>

      <Card>
        <CardHeader title="Your results" subtitle="Newest release first" />
        <CardBody>
          {loading && !data && <LoadingState label="Loading your results…" />}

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

          {!loading && !error && items.length === 0 && (
            <EmptyState
              icon="🏅"
              title="No results yet"
              description="Results appear here once the department publishes them for an examination you have sat."
              action={
                <Button variant="secondary" size="sm" onClick={() => refetch()}>
                  Check again
                </Button>
              }
            />
          )}

          {items.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {items.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center gap-4 py-4">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium text-slate-900">{row.title}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {formatDateTime(row.endTime)} · {row.attemptedQuestions}/{row.totalQuestions} attempted ·
                      released {formatDateTime(row.publishedAt)}
                    </p>
                  </div>

                  <div className="flex items-center gap-3">
                    <span
                      className={`text-lg font-semibold tabular-nums text-slate-900 ${scoreTone(row.percentage) === 'emerald' ? 'text-emerald-600' : scoreTone(row.percentage) === 'sky' ? 'text-sky-600' : 'text-amber-600'}`}
                    >
                      {row.obtainedMarks}/{row.totalMarks}
                    </span>
                    <span className="w-16 text-right text-sm font-medium tabular-nums text-slate-600">
                      {row.percentage}%
                    </span>
                    <Badge tone={STATUS_TONE[row.resultStatus] ?? 'slate'}>{row.resultStatus}</Badge>
                    <Button size="sm" variant="secondary" onClick={() => open(row.id)}>
                      View
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <Modal open={Boolean(selected)} onClose={close} title="Result" subtitle={detail?.exam?.title}>
        {detailLoading && <LoadingState label="Loading result…" />}

        {detailError && (
          <p role="alert" className="text-sm text-rose-600">
            {detailError}
          </p>
        )}

        {detail && !detailLoading && (
          <div className="space-y-5">
            <div className="grid grid-cols-3 gap-3 text-center">
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Score</p>
                <p className="text-lg font-semibold text-slate-900">
                  {detail.obtainedMarks}/{detail.totalMarks}
                </p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Percentage</p>
                <p className="text-lg font-semibold text-slate-900">{detail.percentage}%</p>
              </div>
              <div className="rounded-lg bg-slate-50 p-3">
                <p className="text-xs text-slate-500">Rank</p>
                <p className="text-lg font-semibold text-slate-900">
                  {detail.rank}/{detail.publishedCount}
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg bg-slate-50 px-4 py-3 text-sm">
              <span className="text-slate-600">
                Pass mark: {detail.exam?.passingMarks} · released{' '}
                {formatDateTime(detail.publishedAt)}
              </span>
              <Badge tone={STATUS_TONE[detail.resultStatus] ?? 'slate'}>{detail.resultStatus}</Badge>
            </div>

            <dl className="grid grid-cols-4 gap-2 text-center text-sm">
              <div>
                <dt className="text-xs text-slate-500">Correct</dt>
                <dd className="font-semibold text-emerald-600">{detail.correctAnswers}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Incorrect</dt>
                <dd className="font-semibold text-rose-600">{detail.incorrectAnswers}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Unanswered</dt>
                <dd className="font-semibold text-slate-600">{detail.unanswered}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Total</dt>
                <dd className="font-semibold text-slate-900">{detail.totalQuestions}</dd>
              </div>
            </dl>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                What you recorded
              </h3>
              <ul className="space-y-2">
                {detail.answers.map((answer) => (
                  <li key={answer.questionId} className="rounded-lg border border-slate-200 p-3">
                    <p className="text-sm font-medium text-slate-900">
                      {answer.number}. {answer.text}
                    </p>
                    <p className="mt-1.5 text-sm text-slate-600">
                      {answer.selectedOptionId ? (
                        <>
                          Your answer:{' '}
                          <span className="font-medium text-slate-900">
                            {answer.options.find((option) => option.id === answer.selectedOptionId)?.text ??
                              answer.selectedOptionId}
                          </span>
                        </>
                      ) : (
                        <span className="text-slate-400">Not answered</span>
                      )}
                    </p>
                  </li>
                ))}
              </ul>
            </div>

            <p className="text-xs text-slate-400">
              Marks are computed server-side from the answer key, which is never returned to students.
            </p>
          </div>
        )}
      </Modal>
    </div>
  )
}

export default StudentResultsPage
