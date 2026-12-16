/**
 * Question statuses the palette must distinguish (PRD 8.9).
 *
 * Kept in a `.js` module rather than alongside the palette component so the
 * JSX file only exports components.
 */
export const QUESTION_STATUS = Object.freeze({
  NOT_VISITED: 'NOT_VISITED',
  NOT_ANSWERED: 'NOT_ANSWERED',
  ANSWERED: 'ANSWERED',
  MARKED: 'MARKED',
  ANSWERED_MARKED: 'ANSWERED_MARKED',
})

/** Order matters: a marked question that also has an answer is its own state. */
export function questionStatus({ visited, answer }) {
  const answered = Boolean(answer?.selectedOptionId)
  const marked = Boolean(answer?.isMarkedForReview)

  if (answered && marked) return QUESTION_STATUS.ANSWERED_MARKED
  if (marked) return QUESTION_STATUS.MARKED
  if (answered) return QUESTION_STATUS.ANSWERED
  if (visited) return QUESTION_STATUS.NOT_ANSWERED
  return QUESTION_STATUS.NOT_VISITED
}

/** Counts used by the submit confirmation and the palette legend. */
export function summarise(questions, answers) {
  let answered = 0
  let marked = 0

  for (const question of questions) {
    const answer = answers[question.id]
    if (answer?.selectedOptionId) answered += 1
    if (answer?.isMarkedForReview) marked += 1
  }

  return {
    total: questions.length,
    answered,
    marked,
    unanswered: questions.length - answered,
  }
}

export default questionStatus
