import { useEffect, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'

import { questionsApi } from '../../services/api/questions.api'
import { useToast } from '../../hooks/useToast'
import { Button, Input, Modal, Textarea } from '../../components/ui'
import { cx } from '../../utils/cx'
import { describeApiError } from '../../services/apiError'
import { ImageField } from './ImageField'
import { DIFFICULTIES, OPTION_IDS, DEFAULT_QUESTION, isEmptyOption, questionSchema, toFormValues } from './questionSchemas'

const FIELD = 'w-full rounded-lg border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2'

const LETTER_TONE = {
  correct: 'border-indigo-500 bg-indigo-600 text-white',
  empty: 'border-rose-300 bg-rose-50 text-rose-600',
}

/**
 * Create/edit dialog for a bank question.
 *
 * The correct answer is picked by clicking the letter badge rather than a
 * separate dropdown, so the relationship between "this option" and "this is
 * the answer" is visible instead of implied.
 */
export function QuestionForm({ open, question, subjects, topics, onSaved, onClose }) {
  const toast = useToast()
  const [saving, setSaving] = useState(false)
  const [serverError, setServerError] = useState(null)

  const {
    register,
    handleSubmit,
    reset,
    control,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(questionSchema),
    defaultValues: DEFAULT_QUESTION,
  })

  // `useWatch` rather than `watch()`: the latter returns a fresh function each
  // render, which stops React Compiler from memoising this component at all.
  const options = useWatch({ control, name: 'options' }) ?? []
  const questionMedia = useWatch({ control, name: 'questionMedia' })
  const correctOptionId = useWatch({ control, name: 'correctOptionId' })
  const marks = useWatch({ control, name: 'marks' })
  const negativeMarks = useWatch({ control, name: 'negativeMarks' })

  // Resyncs the form with the question being edited. Deliberately does not
  // touch React state — the stale-error reset belongs to the close path.
  useEffect(() => {
    if (!open) return
    reset(toFormValues(question))
  }, [open, question, reset])

  function close() {
    setServerError(null)
    onClose()
  }

  async function submit(values) {
    setSaving(true)
    setServerError(null)
    try {
      if (question) {
        await questionsApi.update(question._id, values)
        toast.success('Question updated')
      } else {
        await questionsApi.create(values)
        toast.success('Question added to the bank')
      }
      onSaved()
    } catch (caught) {
      setServerError(describeApiError(caught, 'Could not save the question'))
    } finally {
      setSaving(false)
    }
  }

  const penaltyWarning =
    Number(negativeMarks) > Number(marks)
      ? 'Penalty exceeds the marks awarded and will be rejected'
      : null

  return (
    <Modal
      open={open}
      onClose={close}
      size="lg"
      title={question ? 'Edit question' : 'New question'}
      subtitle={
        question
          ? 'Changes are yours to manage; exams already published keep their own copy.'
          : 'Four options, one correct answer — exactly what the paper needs.'
      }
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={handleSubmit(submit)} loading={saving}>
            {question ? 'Save changes' : 'Add to bank'}
          </Button>
        </>
      }
    >
      <form className="space-y-5" onSubmit={handleSubmit(submit)}>
        {serverError && (
          <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">
            {serverError}
          </div>
        )}

        <Textarea
          label="Question"
          rows={3}
          placeholder="What is asked, stated on its own without the answers?"
          error={errors.questionText?.message}
          {...register('questionText')}
        />

        <ImageField
          label="Question image (optional)"
          value={questionMedia}
          onChange={(media) => setValue('questionMedia', media, { shouldDirty: true })}
          error={errors.questionMedia?.message}
        />

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold text-slate-800">
            Options <span className="font-normal text-slate-500">— click a letter to mark the correct answer</span>
          </legend>

          {OPTION_IDS.map((id, index) => {
            const option = options[index] ?? { id, text: '', media: null }
            const isEmpty = isEmptyOption(option)
            const isCorrect = correctOptionId === id
            // Per-row issues come from length; an entirely empty row only
            // surfaces through the array-level refine, so the two are joined
            // here to decide whether this row needs the error treatment.
            const rowError =
              errors.options?.[index]?.text?.message ??
              (isEmpty && errors.options?.message ? errors.options.message : null)

            return (
              <div
                key={id}
                className={cx(
                  'rounded-lg border p-3',
                  rowError ? 'border-rose-300 bg-rose-50/40' : 'border-slate-200',
                )}
              >
                <div className="flex items-start gap-3">
                  <label
                    title={`Mark option ${id} as the correct answer`}
                    className={cx(
                      'flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full border text-sm font-semibold transition-colors',
                      isCorrect ? LETTER_TONE.correct : isEmpty ? LETTER_TONE.empty : 'border-slate-300 bg-white text-slate-600',
                    )}
                  >
                    <input
                      type="radio"
                      value={id}
                      aria-label={`Option ${id} is correct`}
                      className="sr-only"
                      {...register('correctOptionId')}
                    />
                    {id}
                  </label>

                  <div className="min-w-0 flex-1">
                    <textarea
                      rows={1}
                      placeholder={`Option ${id} text`}
                      aria-label={`Option ${id} text`}
                      aria-invalid={rowError ? 'true' : undefined}
                      className={cx(FIELD, 'min-h-9 resize-y')}
                      {...register(`options.${index}.text`)}
                    />
                    {rowError && (
                      <p role="alert" className="mt-1.5 text-xs text-rose-600">
                        {rowError}
                      </p>
                    )}
                  </div>
                </div>

                <div className="mt-2 pl-12">
                  <ImageField
                    label="Option image (optional)"
                    value={option.media}
                    onChange={(media) => setValue(`options.${index}.media`, media, { shouldDirty: true })}
                  />
                </div>
              </div>
            )
          })}

          {errors.options?.message && (
            <p role="alert" className="text-xs text-rose-600">
              {errors.options.message}
            </p>
          )}
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-3">
          <Input
            label="Marks"
            type="number"
            min={1}
            error={errors.marks?.message}
            {...register('marks')}
          />
          <Input
            label="Penalty (negative marks)"
            type="number"
            min={0}
            error={errors.negativeMarks?.message}
            {...register('negativeMarks')}
          />
          <div>
            <label htmlFor="difficulty" className="mb-1.5 block text-sm font-medium text-slate-700">
              Difficulty
            </label>
            <select id="difficulty" className={FIELD} {...register('difficulty')}>
              {DIFFICULTIES.map((level) => (
                <option key={level} value={level}>
                  {level}
                </option>
              ))}
            </select>
          </div>
        </div>

        {penaltyWarning && (
          <p role="alert" className="text-xs text-amber-600">
            {penaltyWarning}
          </p>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="subject" className="mb-1.5 block text-sm font-medium text-slate-700">
              Subject
            </label>
            <input
              id="subject"
              list="bank-subjects"
              placeholder="e.g. Data Structures"
              className={FIELD}
              {...register('subject')}
            />
            <datalist id="bank-subjects">
              {(subjects ?? []).map((subject) => (
                <option key={subject} value={subject} />
              ))}
            </datalist>
            <p role="alert" className="mt-1.5 text-xs text-rose-600">
              {errors.subject?.message ?? ''}
            </p>
          </div>

          <div>
            <label htmlFor="topic" className="mb-1.5 block text-sm font-medium text-slate-700">
              Topic
            </label>
            <input
              id="topic"
              list="bank-topics"
              placeholder="e.g. Searching"
              className={FIELD}
              {...register('topic')}
            />
            <datalist id="bank-topics">
              {(topics ?? []).map((topic) => (
                <option key={topic} value={topic} />
              ))}
            </datalist>
            <p role="alert" className="mt-1.5 text-xs text-rose-600">
              {errors.topic?.message ?? ''}
            </p>
          </div>
        </div>

        <Textarea
          label="Explanation (optional)"
          rows={2}
          placeholder="Shown with the result, so a wrong answer teaches something."
          error={errors.explanation?.message}
          {...register('explanation')}
        />
      </form>
    </Modal>
  )
}

export default QuestionForm
