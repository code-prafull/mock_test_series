import { cx } from '../../utils/cx'
import { QUESTION_STATUS, questionStatus } from './questionStatus'

const CELL = {
  [QUESTION_STATUS.NOT_VISITED]: 'bg-white border-slate-200 text-slate-600 hover:border-slate-400',
  [QUESTION_STATUS.NOT_ANSWERED]: 'bg-rose-50 border-rose-300 text-rose-700 hover:border-rose-500',
  [QUESTION_STATUS.ANSWERED]:
    'bg-emerald-50 border-emerald-400 text-emerald-700 hover:border-emerald-600',
  [QUESTION_STATUS.MARKED]: 'bg-violet-100 border-violet-400 text-violet-700 hover:border-violet-600',
  [QUESTION_STATUS.ANSWERED_MARKED]:
    'bg-violet-600 border-violet-700 text-white hover:bg-violet-500',
}

const LEGEND = [
  { status: QUESTION_STATUS.NOT_VISITED, label: 'Not visited', swatch: 'bg-white border-slate-300' },
  { status: QUESTION_STATUS.NOT_ANSWERED, label: 'Not answered', swatch: 'bg-rose-50 border-rose-400' },
  { status: QUESTION_STATUS.ANSWERED, label: 'Answered', swatch: 'bg-emerald-50 border-emerald-500' },
  { status: QUESTION_STATUS.MARKED, label: 'Marked for review', swatch: 'bg-violet-100 border-violet-500' },
  {
    status: QUESTION_STATUS.ANSWERED_MARKED,
    label: 'Answered & marked',
    swatch: 'bg-violet-600 border-violet-700',
  },
]

/**
 * Navigation palette (PRD 8.9 item 11) plus the status legend.
 * Every cell is a real button so the palette is keyboard reachable.
 */
export function QuestionPalette({ questions, answers, visited, current, onSelect }) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Question palette
        </h2>
        <div className="mt-2 grid grid-cols-6 gap-1.5 sm:grid-cols-8 lg:grid-cols-6">
          {questions.map((question) => {
            const status = questionStatus({
              visited: visited.has(question.id),
              answer: answers[question.id],
            })
            const isCurrent = current === question.number - 1

            return (
              <button
                key={question.id}
                type="button"
                onClick={() => onSelect(question.number - 1)}
                aria-label={`Question ${question.number} — ${status.replace(/_/g, ' ').toLowerCase()}`}
                aria-current={isCurrent ? 'true' : undefined}
                className={cx(
                  'flex h-9 items-center justify-center rounded-md border text-sm font-medium transition-colors',
                  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900 focus-visible:ring-offset-1',
                  CELL[status],
                  isCurrent && 'ring-2 ring-slate-900 ring-offset-1',
                )}
              >
                {question.number}
              </button>
            )
          })}
        </div>
      </div>

      <ul className="space-y-1.5">
        {LEGEND.map((item) => (
          <li key={item.status} className="flex items-center gap-2 text-xs text-slate-600">
            <span
              aria-hidden="true"
              className={cx('inline-block h-3.5 w-3.5 rounded border', item.swatch)}
            />
            {item.label}
          </li>
        ))}
      </ul>
    </div>
  )
}

export default QuestionPalette
