import { useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'

import { examsApi } from '../../services/api/exams.api'
import { questionsApi } from '../../services/api/questions.api'
import { papersApi } from '../../services/api/papers.api'
import { useApi } from '../../hooks/useApi'
import { useToast } from '../../hooks/useToast'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'
import {
  REQUIRED_FIELDS,
  FORMAT_EXAMPLE,
  downloadQuestionFormat,
} from '../questions/questionFormat'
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
import { describeApiError } from '../../services/apiError'

const SELECT =
  'h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500'
const MARKS_INPUT =
  'h-9 w-20 rounded-lg border border-slate-300 bg-white px-2 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500 disabled:bg-slate-50 disabled:text-slate-500'

const TH = 'px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-slate-500'
const TD = 'px-4 py-3 align-top text-sm text-slate-700'

/**
 * Question paper builder for one examination (PRD 8.8).
 *
 * Editing is gated on DRAFT by the server as well as here, so the read-only
 * view for a published paper is honest rather than cosmetic: the paper stops
 * changing the moment the examination is published, and its questions stop
 * being deletable from the bank.
 */
export function PaperPage() {
  const { examId } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const toast = useToast()

  // `/hod/exams/...` or `/faculty/exams/...` — used only to build the back link.
  const section = location.pathname.split('/')[1] || 'hod'
  const listPath = `/${section}/exams`

  const [selected, setSelected] = useState(() => new Set())
  const [bankFilters, setBankFilters] = useState({ q: '', subject: '', page: 1 })
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const importRef = useRef(null)

  const { data: exam, loading: examLoading, error: examError, refetch: refetchExam } = useApi(() =>
    examsApi.get(examId),
  )
  const { data: paper, loading: paperLoading, refetch: refetchPaper } = useApi(() =>
    papersApi.list(examId),
  )
  const { data: meta } = useApi(() => questionsApi.filters())
  const { data: bank, refetch: refetchBank } = useApi((f = bankFilters) =>
    questionsApi.list({
      q: f.q || undefined,
      subject: f.subject || undefined,
      page: f.page,
      limit: 10,
    }),
  )

  useDocumentTitle(exam ? `Paper · ${exam.title}` : 'Question paper')

  // `paper ?? []` would allocate a fresh array every render, which in turn
  // invalidates every memo built on top of it.
  const rows = useMemo(() => paper ?? [], [paper])
  const editable = exam?.status === 'DRAFT'
  const paperTotal = rows.reduce((sum, row) => sum + (row.marks ?? 0), 0)
  const onPaper = useMemo(() => new Set(rows.map((row) => String(row.questionId))), [rows])

  const items = bank?.items ?? []
  const pagination = bank?.pagination

  function updateBank(patch) {
    const next = { ...bankFilters, ...patch }
    setBankFilters(next)
    refetchBank(next)
  }

  function toggle(id) {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  async function run(label, action, { refresh = [refetchPaper, refetchBank] } = {}) {
    setBusy(true)
    try {
      await action()
      await Promise.all(refresh.map((fn) => fn()))
      setSelected(new Set())
    } catch (caught) {
      toast.error(describeApiError(caught, `${label} failed`))
      // Resync so a partial failure cannot leave the view ahead of the server.
      await Promise.all([refetchPaper(), refetchExam()])
    } finally {
      setBusy(false)
    }
  }

  function addSelected() {
    if (selected.size === 0) return
    const count = selected.size
    run('Adding questions', () => papersApi.attach(examId, [...selected])).then(() => {
      toast.success(`${count} question${count === 1 ? '' : 's'} added to the paper`)
    })
  }

  /**
   * Import a JSON file into the bank and put every new question straight on
   * this paper — one file instead of import → search → tick → add.
   */
  async function handleImportFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    let rows
    try {
      const parsed = JSON.parse(await file.text())
      rows = Array.isArray(parsed) ? parsed : parsed.questions
      if (!Array.isArray(rows)) throw new Error('not an array')
    } catch {
      toast.error('That file is not a JSON array of questions.')
      return
    }

    setBusy(true)
    try {
      const report = await questionsApi.import(rows)
      const ids = report.ids ?? []

      if (ids.length) await papersApi.attach(examId, ids)
      await Promise.all([refetchPaper(), refetchBank()])

      if (report.failed.length) {
        const first = report.failed[0]
        const detail = first.details?.[0]
        toast.warning(
          `${report.created} imported${ids.length ? ' and added to the paper' : ''} · ` +
            `${report.failed.length} skipped — row ${first.index + 1}: ` +
            (detail ? `${detail.field} — ${detail.message}` : first.message),
        )
      } else {
        toast.success(
          `${report.created} question${report.created === 1 ? '' : 's'} added to the paper`,
        )
      }
    } catch (caught) {
      toast.error(describeApiError(caught, 'The import failed'))
      await refetchPaper()
    } finally {
      setBusy(false)
    }
  }

  function detach(row) {
    if (
      !window.confirm(
        'Remove this question from the paper? The bank keeps it — only this examination loses it.',
      )
    ) {
      return
    }
    run('Removing the question', () => papersApi.detach(examId, row.questionId)).then(() =>
      toast.success('Question removed from the paper'),
    )
  }

  function move(index, delta) {
    const target = index + delta
    if (target < 0 || target >= rows.length) return

    const order = rows.map((row) => String(row.questionId))
    ;[order[index], order[target]] = [order[target], order[index]]

    run('Reordering the paper', () => papersApi.reorder(examId, order))
  }

  function saveMarks(row, rawValue) {
    const marks = Number(rawValue)
    if (!Number.isFinite(marks) || marks === row.marks) return

    run('Updating marks', () => papersApi.updateRow(examId, row.questionId, { marks })).then(() =>
      toast.success('Marks updated'),
    )
  }

  /* ---------------- guard states ---------------- */

  if (examLoading) return <LoadingState label="Loading examination…" />

  if (examError) {
    return (
      <Card>
        <CardBody>
          <p role="alert" className="text-sm text-rose-600">
            {examError.message}
          </p>
          <Button variant="secondary" size="sm" className="mt-3" onClick={() => refetchExam()}>
            Try again
          </Button>
        </CardBody>
      </Card>
    )
  }

  if (!exam) return null

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={() => navigate(listPath)}
            className="mb-1 text-sm text-slate-500 hover:text-indigo-600"
          >
            ← Back to examinations
          </button>
          <h1 className="text-xl font-semibold text-slate-900">{exam.title}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-slate-500">
            <Badge tone={STATUS_TONE[exam.status] ?? 'slate'}>{exam.status}</Badge>
            <span>pass mark {exam.passingMarks}</span>
            <span>·</span>
            <span>{exam.duration} min</span>
          </div>
        </div>
      </div>

      {!editable && (
        <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">
          This paper is frozen. It can be read and reused as a reference, but an examination stops
          accepting paper changes once it leaves draft.
        </div>
      )}

      {/* ---------------- Summary ---------------- */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Questions" value={rows.length} tone="indigo" hint="On this paper" />
        <StatCard label="Paper total" value={paperTotal} tone="emerald" hint="Sum of question marks" />
        <StatCard label="Pass mark" value={exam.passingMarks} tone="sky" hint="Must not exceed the paper" />
        <StatCard
          label="Status"
          value={rows.length === 0 ? 'Empty' : 'Ready'}
          tone={rows.length === 0 ? 'rose' : 'emerald'}
          hint={rows.length === 0 ? 'Add at least one question' : 'Eligible to publish'}
        />
      </div>

      {editable && rows.length > 0 && paperTotal < exam.passingMarks && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          Publishing would fail: the pass mark ({exam.passingMarks}) is above this paper's total (
          {paperTotal}). Raise the paper's marks or lower the pass mark.
        </div>
      )}

      {editable && rows.length > 0 && paperTotal >= exam.passingMarks && (
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">
          Publishing sets this examination's total marks to the paper total ({paperTotal}) — the paper
          is the source of truth, not the number on the draft form.
        </div>
      )}

      {/* ---------------- Current paper ---------------- */}
      <div>
        <h2 className="mb-3 text-sm font-semibold text-slate-800">Question paper</h2>

        {paperLoading && !paper && <LoadingState label="Loading the paper…" />}

        {rows.length === 0 && !paperLoading && (
          <EmptyState
            icon="📄"
            title="No questions on this paper yet"
            description="Pick questions from the bank below, or import a JSON file — an examination cannot be published with an empty paper."
          />
        )}

        {rows.length > 0 && (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-slate-100">
                <thead className="bg-slate-50">
                  <tr>
                    <th className={`${TH} w-14`}>#</th>
                    <th className={TH}>Question</th>
                    <th className={TH}>Answer</th>
                    <th className={TH}>Marks</th>
                    <th className={`${TH} text-right`}>Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((row, index) => {
                    const snapshot = row.questionSnapshot ?? {}
                    const correct = (snapshot.options ?? []).find(
                      (option) => option.id === snapshot.correctOptionId,
                    )

                    return (
                      <tr key={row._id} className="hover:bg-slate-50/60">
                        <td className={`${TD} text-slate-400`}>{row.displayOrder}</td>
                        <td className={`${TD} max-w-md`}>
                          <p className="line-clamp-2 text-slate-900">{snapshot.questionText}</p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {snapshot.subject} · {snapshot.topic}
                            {snapshot.questionMedia ? ' · image' : ''}
                          </p>
                        </td>
                        <td className={TD}>
                          <Badge tone="indigo">{snapshot.correctOptionId}</Badge>
                          <span className="mt-1 block max-w-[12rem] truncate text-xs text-slate-500">
                            {correct?.text || 'image option'}
                          </span>
                        </td>
                        <td className={TD}>
                          <input
                            key={`${row._id}:${row.marks}`}
                            type="number"
                            min={0}
                            max={1000}
                            defaultValue={row.marks}
                            disabled={!editable || busy}
                            aria-label="Marks for this question"
                            className={MARKS_INPUT}
                            onBlur={(event) => saveMarks(row, event.target.value)}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') event.currentTarget.blur()
                            }}
                          />
                          {row.negativeMarks > 0 && (
                            <span className="mt-1 block text-xs text-rose-500">−{row.negativeMarks}</span>
                          )}
                        </td>
                        <td className={`${TD} text-right`}>
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={!editable || busy || index === 0}
                              onClick={() => move(index, -1)}
                            >
                              ↑
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={!editable || busy || index === rows.length - 1}
                              onClick={() => move(index, 1)}
                            >
                              ↓
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              disabled={!editable || busy}
                              onClick={() => detach(row)}
                            >
                              Remove
                            </Button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      </div>

      {/* ---------------- Bank picker ---------------- */}
      {editable && (
        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-slate-800">Add questions</h2>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => importRef.current?.click()}>
                Import JSON
              </Button>
              <Button variant="secondary" size="sm" onClick={downloadQuestionFormat}>
                Format sample
              </Button>
              <Button disabled={selected.size === 0 || busy} onClick={addSelected}>
                Add {selected.size > 0 ? `${selected.size} ` : ''}to paper
              </Button>
              <input
                ref={importRef}
                type="file"
                accept="application/json,.json"
                tabIndex={-1}
                aria-hidden="true"
                className="sr-only"
                onChange={handleImportFile}
              />
            </div>
          </div>

          <details className="mb-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
            <summary className="cursor-pointer font-medium text-slate-700">
              Importing a JSON file — required fields per row
            </summary>
            <div className="mt-3 grid gap-4 md:grid-cols-2">
              <ul className="space-y-1 text-slate-600">
                {REQUIRED_FIELDS.map((field) => (
                  <li key={field} className="flex gap-2">
                    <span className="text-indigo-500">•</span>
                    <code className="font-mono text-xs">{field}</code>
                  </li>
                ))}
              </ul>
              <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs leading-relaxed text-slate-100">
                {FORMAT_EXAMPLE}
              </pre>
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Imported questions are saved to the bank and attached to this paper automatically.
            </p>
          </details>

          <Card>
            <CardBody>
              <form
                className="flex flex-wrap items-end gap-3"
                onSubmit={(event) => {
                  event.preventDefault()
                  updateBank({ q: query.trim(), page: 1 })
                }}
              >
                <div className="w-full sm:w-72">
                  <Input
                    label="Search the bank"
                    placeholder="topic, keyword…"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </div>
                <div className="w-full sm:w-52">
                  <label htmlFor="paperSubject" className="mb-1.5 block text-sm font-medium text-slate-700">
                    Subject
                  </label>
                  <select
                    id="paperSubject"
                    value={bankFilters.subject}
                    onChange={(event) => updateBank({ subject: event.target.value, page: 1 })}
                    className={SELECT}
                  >
                    <option value="">All subjects</option>
                    {(meta?.subjects ?? []).map((subject) => (
                      <option key={subject} value={subject}>
                        {subject}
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

          <div className="mt-3">
            {items.length === 0 ? (
              <EmptyState
                icon="📚"
                title="No questions match"
                description="Clear the filters, or add questions to the bank first."
              />
            ) : (
              <Card className="overflow-hidden">
                <ul className="divide-y divide-slate-100">
                  {items.map((question) => {
                    const already = onPaper.has(String(question._id))
                    const checked = selected.has(String(question._id))

                    return (
                      <li key={question._id} className="flex items-start gap-3 px-4 py-3">
                        <input
                          type="checkbox"
                          checked={checked || already}
                          disabled={already}
                          onChange={() => toggle(String(question._id))}
                          aria-label={`Select ${question.questionText}`}
                          className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 disabled:opacity-50"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="line-clamp-2 text-sm text-slate-900">{question.questionText}</p>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {question.subject} · {question.topic} · {question.marks} marks
                          </p>
                        </div>
                        {already ? (
                          <Badge tone="emerald">On paper</Badge>
                        ) : (
                          <Badge tone={question.difficulty === 'HARD' ? 'rose' : question.difficulty === 'EASY' ? 'emerald' : 'amber'}>
                            {question.difficulty}
                          </Badge>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </Card>
            )}
          </div>

          {pagination && pagination.totalPages > 1 && (
            <div className="mt-3 flex items-center justify-between">
              <p className="text-sm text-slate-500">
                Page {pagination.page} of {pagination.totalPages} · {pagination.total} total
              </p>
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!pagination.hasPrev}
                  onClick={() => updateBank({ page: bankFilters.page - 1 })}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={!pagination.hasNext}
                  onClick={() => updateBank({ page: bankFilters.page + 1 })}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export default PaperPage
