import { useRef, useState } from 'react'

import { questionsApi } from '../../services/api/questions.api'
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
} from '../../components/ui'
import { describeApiError } from '../../services/apiError'
import { QuestionForm } from './QuestionForm'
import { OPTION_IDS } from './questionSchemas'
import {
  REQUIRED_FIELDS,
  FORMAT_EXAMPLE,
  downloadQuestionFormat,
} from './questionFormat'

const DIFFICULTY_TONE = { EASY: 'emerald', MEDIUM: 'amber', HARD: 'rose' }
const SELECT =
  'h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500'

const TITLES = {
  HOD: {
    title: 'Question bank',
    subtitle: 'Shared across the department — every faculty member can reuse these questions.',
    doc: 'Question bank',
  },
  FACULTY: {
    title: 'Question bank',
    subtitle: 'Questions you wrote, plus the department bank you can draw from.',
    doc: 'Question bank',
  },
}

const TH = 'px-4 py-3 text-left text-xs font-medium uppercase tracking-wide text-slate-500'
const TD = 'px-4 py-3 align-top text-sm text-slate-700'

const EMPTY_FILTERS = { q: '', subject: '', topic: '', difficulty: '', mine: false, page: 1 }

/**
 * HOD may edit anything in the bank; faculty only their own questions.
 * The server enforces this too — this just avoids offering a button that is
 * guaranteed to be refused.
 */
function canManage(question, role, user) {
  if (role === 'HOD') return true
  return String(question.createdBy) === String(user?.id ?? user?._id)
}

export function QuestionsPage() {
  const { role, user } = useAuth()
  const toast = useToast()
  const copy = TITLES[role] ?? TITLES.FACULTY
  useDocumentTitle(copy.doc)

  const [query, setQuery] = useState('')
  const [filters, setFilters] = useState(EMPTY_FILTERS)

  const { data: meta } = useApi(() => questionsApi.filters())

  const { data, loading, error, refetch } = useApi((f = filters) =>
    questionsApi.list({
      q: f.q || undefined,
      subject: f.subject || undefined,
      topic: f.topic || undefined,
      difficulty: f.difficulty || undefined,
      mine: f.mine || undefined,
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
    setFilters(EMPTY_FILTERS)
    refetch(EMPTY_FILTERS)
  }

  const items = data?.items ?? []
  const pagination = data?.pagination
  const hasFilters = Boolean(filters.q || filters.subject || filters.topic || filters.difficulty || filters.mine)

  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  const [deletingId, setDeletingId] = useState(null)
  const importRef = useRef(null)

  function openCreate() {
    setEditing(null)
    setFormOpen(true)
  }

  function openEdit(question) {
    setEditing(question)
    setFormOpen(true)
  }

  async function remove(question) {
    if (
      !window.confirm(
        'Delete this question from the bank? Examinations already published keep their own copy of it.',
      )
    ) {
      return
    }

    setDeletingId(question._id)
    try {
      await questionsApi.remove(question._id)
      toast.success('Question deleted')
      await refetch()
    } catch (caught) {
      toast.error(describeApiError(caught, 'Could not delete the question'))
    } finally {
      setDeletingId(null)
    }
  }

  /**
   * Accepts either a bare JSON array or the `{ questions: [...] }` wrapper the
   * export format uses, so both hand-written files and saved exports work.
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

    try {
      const report = await questionsApi.import(rows)
      if (report.failed.length) {
        // The server reports every bad row; show the first few verbatim so
        // the file can be fixed in one pass instead of one 400 at a time.
        const shown = report.failed
          .slice(0, 3)
          .map((f) => {
            const detail = f.details?.[0]
            return `row ${f.index + 1}: ${detail ? `${detail.field} — ${detail.message}` : f.message}`
          })
          .join(' · ')
        const more = report.failed.length > 3 ? ` (+${report.failed.length - 3} more)` : ''
        toast.warning(`${report.created} imported · ${report.failed.length} skipped — ${shown}${more}`)
      } else {
        toast.success(`${report.created} question${report.created === 1 ? '' : 's'} imported`)
      }
      refetch()
    } catch (caught) {
      toast.error(describeApiError(caught, 'The import failed'))
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">{copy.title}</h1>
          <p className="mt-1 text-sm text-slate-500">{copy.subtitle}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={downloadQuestionFormat}>
            Format sample
          </Button>
          <Button variant="secondary" onClick={() => importRef.current?.click()}>
            Import JSON
          </Button>
          <Button onClick={openCreate}>+ New question</Button>
          <input
            ref={importRef}
            type="file"
            accept="application/json,.json"
            // Driven by the visible button above — see ImageField for why the
            // input itself is hidden from the accessibility tree.
            tabIndex={-1}
            aria-hidden="true"
            className="sr-only"
            onChange={handleImportFile}
          />
        </div>
      </div>

      {/* ---------------- Import format ---------------- */}
      <details className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
        <summary className="cursor-pointer font-medium text-slate-700">
          JSON import format — what a question file must contain
        </summary>
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <div>
            <p className="mb-1.5 font-medium text-slate-700">Required in every row</p>
            <ul className="space-y-1 text-slate-600">
              {REQUIRED_FIELDS.map((field) => (
                <li key={field} className="flex gap-2">
                  <span className="text-indigo-500">•</span>
                  <code className="font-mono text-xs">{field}</code>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-slate-500">
              Optional: <code className="font-mono">negativeMarks</code>,{' '}
              <code className="font-mono">difficulty</code> (EASY/MEDIUM/HARD),{' '}
              <code className="font-mono">explanation</code>. Wrap the rows in{' '}
              <code className="font-mono">{"{ \"questions\": [...] }"}</code> or send a bare array.
            </p>
            <Button size="sm" variant="secondary" className="mt-3" onClick={downloadQuestionFormat}>
              Download format sample
            </Button>
          </div>
          <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-xs leading-relaxed text-slate-100">
            {FORMAT_EXAMPLE}
          </pre>
        </div>
      </details>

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
            <div className="w-full sm:w-72">
              <Input
                label="Search questions"
                placeholder="binary search, normalization…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>

            <div className="w-full sm:w-48">
              <label htmlFor="subjectFilter" className="mb-1.5 block text-sm font-medium text-slate-700">
                Subject
              </label>
              <select
                id="subjectFilter"
                value={filters.subject}
                onChange={(event) => update({ subject: event.target.value, page: 1 })}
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

            <div className="w-full sm:w-48">
              <label htmlFor="topicFilter" className="mb-1.5 block text-sm font-medium text-slate-700">
                Topic
              </label>
              <select
                id="topicFilter"
                value={filters.topic}
                onChange={(event) => update({ topic: event.target.value, page: 1 })}
                className={SELECT}
              >
                <option value="">All topics</option>
                {(meta?.topics ?? []).map((topic) => (
                  <option key={topic} value={topic}>
                    {topic}
                  </option>
                ))}
              </select>
            </div>

            <div className="w-full sm:w-44">
              <label htmlFor="difficultyFilter" className="mb-1.5 block text-sm font-medium text-slate-700">
                Difficulty
              </label>
              <select
                id="difficultyFilter"
                value={filters.difficulty}
                onChange={(event) => update({ difficulty: event.target.value, page: 1 })}
                className={SELECT}
              >
                <option value="">Any difficulty</option>
                <option value="EASY">Easy</option>
                <option value="MEDIUM">Medium</option>
                <option value="HARD">Hard</option>
              </select>
            </div>

            <label className="flex h-11 cursor-pointer items-center gap-2 text-sm text-slate-700">
              <input
                type="checkbox"
                checked={filters.mine}
                onChange={(event) => update({ mine: event.target.checked, page: 1 })}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              Only questions I wrote
            </label>

            <Button type="submit" variant="secondary">
              Apply
            </Button>
          </form>
        </CardBody>
      </Card>

      {/* ---------------- List ---------------- */}
      {loading && !data && <LoadingState label="Loading questions…" />}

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
          icon="📚"
          title={hasFilters ? 'No questions match those filters' : 'The bank is empty'}
          description={
            hasFilters
              ? 'Try broadening the search, or clear the filters.'
              : 'Questions live here so any examination can be assembled from them in minutes.'
          }
          action={
            hasFilters ? (
              <Button variant="secondary" onClick={clearFilters}>
                Clear filters
              </Button>
            ) : (
              <Button onClick={openCreate}>Add the first question</Button>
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
                  <th className={TH}>Question</th>
                  <th className={TH}>Subject · topic</th>
                  <th className={TH}>Answer</th>
                  <th className={TH}>Marks</th>
                  <th className={TH}>Difficulty</th>
                  <th className={`${TH} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((question) => {
                  const correct = (question.options ?? []).find(
                    (option) => option.id === question.correctOptionId,
                  )
                  const managed = canManage(question, role, user)

                  return (
                    <tr key={question._id} className="hover:bg-slate-50/60">
                      <td className={`${TD} max-w-md`}>
                        <p className="line-clamp-2 font-medium text-slate-900">{question.questionText}</p>
                        <p className="mt-0.5 text-xs text-slate-500">
                          {OPTION_IDS.join(' · ')} options
                          {question.questionMedia ? ' · image' : ''}
                        </p>
                      </td>
                      <td className={TD}>
                        <span className="block">{question.subject}</span>
                        <span className="block text-xs text-slate-500">{question.topic}</span>
                      </td>
                      <td className={TD}>
                        <Badge tone="indigo">{question.correctOptionId}</Badge>
                        <span className="mt-1 block max-w-[14rem] truncate text-xs text-slate-500">
                          {correct?.text || 'image option'}
                        </span>
                      </td>
                      <td className={TD}>
                        {question.marks}
                        {question.negativeMarks > 0 && (
                          <span className="block text-xs text-rose-500">−{question.negativeMarks}</span>
                        )}
                      </td>
                      <td className={TD}>
                        <Badge tone={DIFFICULTY_TONE[question.difficulty] ?? 'slate'}>
                          {question.difficulty}
                        </Badge>
                      </td>
                      <td className={`${TD} text-right`}>
                        {managed ? (
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <Button variant="secondary" size="sm" onClick={() => openEdit(question)}>
                              Edit
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              loading={deletingId === question._id}
                              disabled={deletingId !== null && deletingId !== question._id}
                              onClick={() => remove(question)}
                            >
                              Delete
                            </Button>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">Shared</span>
                        )}
                      </td>
                    </tr>
                  )
                })}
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

      <QuestionForm
        open={formOpen}
        question={editing}
        subjects={meta?.subjects}
        topics={meta?.topics}
        onClose={() => setFormOpen(false)}
        onSaved={() => {
          setFormOpen(false)
          refetch()
        }}
      />
    </div>
  )
}

export default QuestionsPage
