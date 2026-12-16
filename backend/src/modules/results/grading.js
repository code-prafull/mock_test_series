/**
 * Marks one attempt against the answer key (PRD 8.12).
 *
 * Deliberately pure — no database, no clock, no side effects — so the same
 * attempt can be re-evaluated on demand (PRD 8.13 "recalculate authorized
 * results") and produce byte-identical numbers every time. Everything that
 * touches Mongo lives in result.service.js.
 *
 * Obtained Marks = Correct Answer Marks - Incorrect Answer Penalties (8.12)
 */

/** Two decimals: floating point drift must never reach a student's score. */
function round2(value) {
  return Math.round(value * 100) / 100
}

/**
 * @param {object} input
 * @param {Array<{questionId: string, marks: number, negativeMarks?: number, correctOptionId: string}>} input.paper
 * @param {Record<string, string|null>} input.answers  questionId -> selected option id
 * @param {number} input.totalMarks       paper total, already derived at publish
 * @param {number} input.passingMarks     pass mark from the examination definition
 * @param {boolean} input.negativeMarkingEnabled
 */
export function gradeAttempt({
  paper,
  answers = {},
  totalMarks,
  passingMarks,
  negativeMarkingEnabled = false,
}) {
  let correctAnswers = 0
  let incorrectAnswers = 0
  let unanswered = 0
  let obtainedMarks = 0
  let penaltyTotal = 0

  for (const row of paper) {
    const selected = answers[row.questionId] ?? null

    if (selected == null) {
      unanswered += 1
      continue
    }

    if (selected === row.correctOptionId) {
      correctAnswers += 1
      obtainedMarks += row.marks
      continue
    }

    incorrectAnswers += 1
    // PRD 8.12: a penalty applies only when negative marking is enabled for
    // the examination, and then at the weight configured for that question.
    if (negativeMarkingEnabled) penaltyTotal += row.negativeMarks ?? 0
  }

  obtainedMarks -= penaltyTotal

  // Deliberately NOT floored at zero: a student who answers everything wrong
  // under negative marking has genuinely lost marks, and hiding that would
  // make the reported percentage a lie.
  const safeTotal = totalMarks > 0 ? totalMarks : 0
  const percentage = safeTotal > 0 ? round2((obtainedMarks / safeTotal) * 100) : 0

  return {
    totalQuestions: paper.length,
    attemptedQuestions: correctAnswers + incorrectAnswers,
    correctAnswers,
    incorrectAnswers,
    unanswered,
    obtainedMarks: round2(obtainedMarks),
    totalMarks: safeTotal,
    percentage,
    /** PRD 8.12 evaluation output — pass/fail against the configured mark. */
    resultStatus: obtainedMarks >= passingMarks ? 'PASS' : 'FAIL',
    penaltyTotal: round2(penaltyTotal),
  }
}

export default gradeAttempt
