import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm, useFieldArray, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'

import { Button, Input, Modal } from '../../components/ui'
import { departmentsApi } from '../../services/api/departments.api'
import { facultyApi } from '../../services/api/faculty.api'
import { examsApi } from '../../services/api/exams.api'
import { questionsApi } from '../../services/api/questions.api'
import { papersApi } from '../../services/api/papers.api'
import { describeApiError } from '../../services/apiError'
import { useApi } from '../../hooks/useApi'
import { ROLES } from '../../constants'
import { questionSchema, OPTION_IDS } from '../questions/questionSchemas'
import {
  REQUIRED_FIELDS,
  FORMAT_EXAMPLE,
  downloadQuestionFormat,
} from '../questions/questionFormat'

/** Accounts are serialised through `toPublic()`, which exposes `id` rather
 *  than Mongo's `_id`. Read both so a checkbox value is never `undefined` —
 *  an undefined value would submit the literal string "on" and fail validation. */
const facultyIdOf = (f) => String(f.id ?? f._id ?? '')

const FALLBACK_SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8]
const FALLBACK_SECTIONS = ['A', 'B', 'C', 'D']

const groupSchema = z.object({
  semester: z.number({ message: 'Required' }).int().min(1).max(8),
  section: z.string().trim().toUpperCase().min(1, 'Required').max(10),
})

/**
 * Client-side mirror of the backend `createExamSchema`. Times stay ISO-ish
 * strings here and are converted to Date on submit — coercing them inside the
 * schema would rewrite the live form values and break the datetime inputs.
 */
const examSchema = z
  .object({
    title: z.string().trim().min(3, 'Title is too short').max(160),
    description: z.string().trim().max(1000).optional(),
    instructions: z.string().trim().max(4000).optional(),

    duration: z.number({ message: 'Required' }).int('Whole minutes only').min(1).max(600),

    startTime: z.string().min(1, 'Pick a start time'),
    endTime: z.string().min(1, 'Pick an end time'),

    totalMarks: z.number({ message: 'Required' }).min(1, 'At least 1').max(10_000),
    passingMarks: z.number({ message: 'Required' }).min(0).max(10_000),

    negativeMarkingEnabled: z.boolean().optional(),
    negativeMarks: z.number().min(0).max(100).optional(),

    assignedGroups: z.array(groupSchema).min(1, 'Assign at least one semester/section'),
    facultyIds: z.array(z.string()).optional(),

    questionOrder: z.enum(['SEQUENTIAL', 'RANDOM']).optional(),
    optionOrder: z.enum(['SEQUENTIAL', 'RANDOM']).optional(),
    resultVisibility: z.enum(['IMMEDIATE', 'CONTROLLED']).optional(),
  })
  .refine((v) => new Date(v.endTime) > new Date(v.startTime), {
    message: 'End time must be after the start time',
    path: ['endTime'],
  })
  .refine((v) => v.passingMarks <= v.totalMarks, {
    message: 'Passing marks cannot exceed total marks',
    path: ['passingMarks'],
  })
  .refine((v) => !v.negativeMarkingEnabled || (v.negativeMarks ?? 0) > 0, {
    message: 'Enter the penalty per wrong answer',
    path: ['negativeMarks'],
  })

/** Local datetime-local value (no seconds, no Z) from a Date. */
function toLocalInput(date) {
  const d = date instanceof Date ? date : new Date(date)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function defaultsFor(exam) {
  if (exam) {
    return {
      title: exam.title,
      description: exam.description ?? '',
      instructions: exam.instructions ?? '',
      duration: exam.duration,
      startTime: toLocalInput(exam.startTime),
      endTime: toLocalInput(exam.endTime),
      totalMarks: exam.totalMarks,
      passingMarks: exam.passingMarks,
      negativeMarkingEnabled: Boolean(exam.negativeMarkingEnabled),
      negativeMarks: exam.negativeMarks ?? 0,
      assignedGroups: (exam.assignedGroups ?? []).map((g) => ({ ...g })),
      facultyIds: (exam.facultyIds ?? []).map(String),
      questionOrder: exam.questionOrder ?? 'SEQUENTIAL',
      optionOrder: exam.optionOrder ?? 'SEQUENTIAL',
      resultVisibility: exam.resultVisibility ?? 'CONTROLLED',
    }
  }

  const start = new Date(Date.now() + 60 * 60 * 1000)
  const end = new Date(start.getTime() + 60 * 60 * 1000)
  return {
    title: '',
    description: '',
    instructions: '',
    duration: 60,
    startTime: toLocalInput(start),
    endTime: toLocalInput(end),
    totalMarks: 100,
    passingMarks: 40,
    negativeMarkingEnabled: false,
    negativeMarks: 0,
    assignedGroups: [{ semester: 5, section: 'A' }],
    facultyIds: [],
    questionOrder: 'SEQUENTIAL',
    optionOrder: 'SEQUENTIAL',
    resultVisibility: 'CONTROLLED',
  }
}

const SELECT_CLASS =
  'h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500'

function FieldError({ message }) {
  if (!message) return null
  return (
    <p role="alert" className="mt-1.5 text-xs text-rose-600">
      {message}
    </p>
  )
}

/**
 * Reads a question file the same way the bank importer does — a bare array or
 * the `{ questions: [...] }` wrapper — and checks every row against the same
 * schema the server uses, so a mistake is reported here instead of after the
 * examination has already been created.
 *
 * Returns `{ rows }` when the whole file is usable, `{ errors }` otherwise.
 */
async function parseQuestionFile(file) {
  let parsed
  try {
    parsed = JSON.parse(await file.text())
  } catch {
    return { errors: ['That file is not valid JSON.'] }
  }

  const list = Array.isArray(parsed) ? parsed : parsed?.questions
  if (!Array.isArray(list)) {
    return { errors: ['Expected an array of questions, or { "questions": [...] }.'] }
  }
  if (list.length === 0) return { errors: ['The file has no questions in it.'] }

  const errors = []
  const rows = []

  list.forEach((item, index) => {
    const result = questionSchema.safeParse(item)
    if (!result.success) {
      const first = result.error.issues[0]
      errors.push(
        `Row ${index + 1}: ${first ? `${first.path.join('.')} — ${first.message}` : 'invalid question'}`,
      )
      return
    }

    // zod checks each option id is A–D but not that the four are distinct.
    const ids = result.data.options.map((option) => option.id)
    if (new Set(ids).size !== 4 || OPTION_IDS.some((id) => !ids.includes(id))) {
      errors.push(`Row ${index + 1}: options must be A, B, C and D, each exactly once`)
      return
    }

    rows.push(result.data)
  })

  return errors.length ? { errors } : { rows }
}

/**
 * Create/edit dialog shared by the HOD and faculty screens.
 * `exam` is null when creating.
 */
export function ExamForm({ open, exam, role, onClose, onSaved }) {
  const isEditing = Boolean(exam)
  const isHod = role === ROLES.HOD

  const [saving, setSaving] = useState(false)
  const [serverError, setServerError] = useState(null)

  /** Questions picked up from a JSON file, ready to import with the exam. */
  const [questionRows, setQuestionRows] = useState([])
  const [questionErrors, setQuestionErrors] = useState([])
  const questionFileRef = useRef(null)

  const { data: departments } = useApi(() => departmentsApi.list(), { immediate: open })
  const { data: faculty } = useApi(() => facultyApi.list({ limit: 100 }), {
    immediate: open && isHod,
  })

  const {
    register,
    handleSubmit,
    reset,
    control,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(examSchema),
    defaultValues: defaultsFor(exam),
  })

  const { fields, append, remove } = useFieldArray({ control, name: 'assignedGroups' })

  // Re-seed the form whenever the dialog opens or the target exam changes.
  useEffect(() => {
    if (open) reset(defaultsFor(exam))
  }, [open, exam, reset])

  /** Closing drops any file the user had staged for import. */
  function close() {
    setQuestionRows([])
    setQuestionErrors([])
    onClose?.()
  }

  const semesters = useMemo(() => {
    const list = [...new Set(departments?.flatMap((d) => d.semesters ?? []) ?? [])]
    return list.length ? list : FALLBACK_SEMESTERS
  }, [departments])

  const sections = useMemo(() => {
    const list = [...new Set(departments?.flatMap((d) => d.sections ?? []) ?? [])]
    return list.length ? list : FALLBACK_SECTIONS
  }, [departments])

  const negativeOn = useWatch({ control, name: 'negativeMarkingEnabled' })
  const chosenFaculty = useWatch({ control, name: 'facultyIds' }) ?? []

  async function handleQuestionFile(event) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    const outcome = await parseQuestionFile(file)
    if (outcome.errors) {
      setQuestionErrors(outcome.errors)
      setQuestionRows([])
    } else {
      setQuestionRows(outcome.rows)
      setQuestionErrors([])
    }
  }

  async function onSubmit(values) {
    setSaving(true)
    setServerError(null)
    try {
      const payload = {
        ...values,
        description: values.description || '',
        instructions: values.instructions || '',
        startTime: new Date(values.startTime).toISOString(),
        endTime: new Date(values.endTime).toISOString(),
        negativeMarks: values.negativeMarkingEnabled ? values.negativeMarks ?? 0 : 0,
        facultyIds: isHod ? values.facultyIds ?? [] : undefined,
      }

      // The created examination is handed back so the caller can send the
      // user straight to its paper — creating a draft is only half the job.
      const saved = await (isEditing ? examsApi.update(exam._id, payload) : examsApi.create(payload))

      // Questions imported here are attached to the new paper in the same
      // step, so an examination can be built in one pass. A failure here
      // must not undo the examination that already exists — it is reported
      // through `report` instead.
      let report = null
      if (!isEditing && questionRows.length && saved) {
        try {
          report = await questionsApi.import(questionRows)
          const ids = report.ids ?? []
          if (ids.length) await papersApi.attach(saved._id ?? saved.id, ids)
        } catch (caught) {
          report = {
            created: 0,
            failed: questionRows.length,
            error: describeApiError(caught, 'the questions could not be added'),
          }
        }
      }

      onSaved?.(saved, report)
    } catch (caught) {
      setServerError(describeApiError(caught, 'Could not save the examination'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal
      open={open}
      onClose={close}
      size="lg"
      title={isEditing ? `Edit ${exam.title}` : 'New examination'}
      subtitle={
        isEditing
          ? 'Only draft examinations can be edited.'
          : 'Students are assigned by semester and section.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            Cancel
          </Button>
          <Button onClick={handleSubmit(onSubmit)} loading={saving}>
            {saving ? 'Saving…' : isEditing ? 'Save changes' : 'Create draft'}
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-4">
        <Input
          label="Title"
          placeholder="Data Structures — Unit Test 3"
          error={errors.title?.message}
          {...register('title')}
        />

        <div className="grid gap-4 sm:grid-cols-3">
          <Input
            label="Duration (minutes)"
            type="number"
            min={1}
            max={600}
            error={errors.duration?.message}
            {...register('duration', { valueAsNumber: true })}
          />
          <Input
            label="Total marks"
            type="number"
            min={1}
            error={errors.totalMarks?.message}
            {...register('totalMarks', { valueAsNumber: true })}
          />
          <Input
            label="Passing marks"
            type="number"
            min={0}
            error={errors.passingMarks?.message}
            {...register('passingMarks', { valueAsNumber: true })}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Starts"
            type="datetime-local"
            error={errors.startTime?.message}
            {...register('startTime')}
          />
          <Input
            label="Ends"
            type="datetime-local"
            error={errors.endTime?.message}
            {...register('endTime')}
          />
        </div>

        {/* ---------------- Assigned students ---------------- */}
        <fieldset>
          <legend className="mb-2 text-sm font-medium text-slate-700">
            Assigned students
          </legend>
          <div className="space-y-2">
            {fields.map((field, index) => (
              <div key={field.id} className="flex items-end gap-2">
                <div className="flex-1">
                  <select
                    aria-label={`Semester ${index + 1}`}
                    className={SELECT_CLASS}
                    {...register(`assignedGroups.${index}.semester`, { valueAsNumber: true })}
                  >
                    {semesters.map((s) => (
                      <option key={s} value={s}>
                        Semester {s}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex-1">
                  <select
                    aria-label={`Section ${index + 1}`}
                    className={SELECT_CLASS}
                    {...register(`assignedGroups.${index}.section`)}
                  >
                    {sections.map((s) => (
                      <option key={s} value={s}>
                        Section {s}
                      </option>
                    ))}
                  </select>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => remove(index)}
                  disabled={fields.length === 1}
                >
                  Remove
                </Button>
              </div>
            ))}
          </div>
          <FieldError message={errors.assignedGroups?.message} />
          <Button
            variant="secondary"
            size="sm"
            className="mt-2"
            onClick={() => append({ semester: 5, section: 'A' })}
          >
            + Add group
          </Button>
        </fieldset>

        {/* ---------------- Faculty (HOD assigns) ---------------- */}
        {isHod && faculty?.length > 0 && (
          <fieldset>
            <legend className="mb-2 text-sm font-medium text-slate-700">
              Faculty who can manage this exam
            </legend>
            <p className="mb-1.5 text-xs text-slate-500">
              {chosenFaculty.length} selected · you always keep access to your own exam
            </p>
            <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-3">
              {faculty.map((f) => (
                <label
                  key={facultyIdOf(f)}
                  className="flex cursor-pointer items-center gap-2 text-sm text-slate-700"
                >
                  <input
                    type="checkbox"
                    value={facultyIdOf(f)}
                    {...register('facultyIds')}
                  />
                  {f.name} <span className="text-slate-400">({f.email})</span>
                </label>
              ))}
            </div>
            {errors.facultyIds && <FieldError message={errors.facultyIds.message} />}
          </fieldset>
        )}

        {/* ---------------- Marking ---------------- */}
        <div className="rounded-lg border border-slate-200 p-3">
          <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
            <input type="checkbox" {...register('negativeMarkingEnabled')} />
            Negative marking
          </label>
          {negativeOn && (
            <div className="mt-3">
              <Input
                label="Penalty per wrong answer"
                type="number"
                step="0.25"
                min={0}
                error={errors.negativeMarks?.message}
                {...register('negativeMarks', { valueAsNumber: true })}
              />
            </div>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="questionOrder" className="mb-1.5 block text-sm font-medium text-slate-700">
              Question order
            </label>
            <select id="questionOrder" className={SELECT_CLASS} {...register('questionOrder')}>
              <option value="SEQUENTIAL">As in paper</option>
              <option value="RANDOM">Shuffled</option>
            </select>
          </div>
          <div>
            <label htmlFor="optionOrder" className="mb-1.5 block text-sm font-medium text-slate-700">
              Option order
            </label>
            <select id="optionOrder" className={SELECT_CLASS} {...register('optionOrder')}>
              <option value="SEQUENTIAL">As in paper</option>
              <option value="RANDOM">Shuffled</option>
            </select>
          </div>
          <div>
            <label htmlFor="resultVisibility" className="mb-1.5 block text-sm font-medium text-slate-700">
              Result visibility
            </label>
            <select id="resultVisibility" className={SELECT_CLASS} {...register('resultVisibility')}>
              <option value="CONTROLLED">After HOD publishes</option>
              <option value="IMMEDIATE">Immediately after submit</option>
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="instructions" className="mb-1.5 block text-sm font-medium text-slate-700">
            Instructions for students
          </label>
          <textarea
            id="instructions"
            rows={3}
            placeholder="Answer all questions. You may revisit answers before submitting."
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500"
            {...register('instructions')}
          />
          {errors.instructions && <FieldError message={errors.instructions.message} />}
        </div>

        {/* ---------------- Questions (optional, at creation) ---------------- */}
        {!isEditing && (
          <div className="rounded-lg border border-slate-200 p-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-700">Questions</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Optional — import a JSON file and every question lands on this paper
                  automatically. You can also add them later from the paper builder.
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2">
                <Button variant="secondary" size="sm" onClick={() => questionFileRef.current?.click()}>
                  Import JSON
                </Button>
                <Button variant="ghost" size="sm" onClick={downloadQuestionFormat}>
                  Format sample
                </Button>
                {questionRows.length > 0 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setQuestionRows([])
                      setQuestionErrors([])
                    }}
                  >
                    Clear
                  </Button>
                )}
              </div>
              <input
                ref={questionFileRef}
                type="file"
                accept="application/json,.json"
                tabIndex={-1}
                aria-hidden="true"
                className="sr-only"
                onChange={handleQuestionFile}
              />
            </div>

            {questionErrors.length > 0 && (
              <div role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
                <p className="font-medium">Fix these in the file, then import again:</p>
                <ul className="mt-1 list-inside list-disc space-y-0.5">
                  {questionErrors.slice(0, 5).map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                  {questionErrors.length > 5 && <li>…and {questionErrors.length - 5} more</li>}
                </ul>
              </div>
            )}

            {questionRows.length > 0 && (
              <div className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                {questionRows.length} question{questionRows.length === 1 ? '' : 's'} ready ·{' '}
                {questionRows.reduce((sum, row) => sum + row.marks, 0)} marks total
                <ul className="mt-1.5 space-y-0.5 text-slate-600">
                  {questionRows.slice(0, 3).map((row, index) => (
                    <li key={`${row.questionText}-${index}`} className="truncate">
                      {index + 1}. {row.questionText}
                    </li>
                  ))}
                  {questionRows.length > 3 && <li>…and {questionRows.length - 3} more</li>}
                </ul>
              </div>
            )}

            <details className="mt-3 text-xs text-slate-600">
              <summary className="cursor-pointer font-medium">Format of the JSON file</summary>
              <div className="mt-2 grid gap-3 md:grid-cols-2">
                <ul className="space-y-1">
                  {REQUIRED_FIELDS.map((field) => (
                    <li key={field} className="flex gap-1.5">
                      <span className="text-indigo-500">•</span>
                      <code className="font-mono">{field}</code>
                    </li>
                  ))}
                </ul>
                <pre className="overflow-x-auto rounded-lg bg-slate-900 p-2.5 text-[11px] leading-relaxed text-slate-100">
                  {FORMAT_EXAMPLE}
                </pre>
              </div>
            </details>
          </div>
        )}

        {serverError && (
          <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {serverError}
          </p>
        )}
      </form>
    </Modal>
  )
}

export default ExamForm
