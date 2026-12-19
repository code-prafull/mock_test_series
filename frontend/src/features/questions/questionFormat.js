/**
 * The accepted shape of a bulk question import (PRD 8.7).
 *
 * The endpoint validates every row on its own, so the file may be a bare
 * array or the `{ questions: [...] }` wrapper the export format uses. These
 * constants exist so the UI can show — and hand out — exactly what the
 * validator expects instead of making the user guess from a 400.
 */

/** One row, filled in with values that always validate. */
export const SAMPLE_QUESTION = {
  questionText: 'Which data structure works on the LIFO principle?',
  options: [
    { id: 'A', text: 'Queue' },
    { id: 'B', text: 'Stack' },
    { id: 'C', text: 'Linked list' },
    { id: 'D', text: 'Binary tree' },
  ],
  correctOptionId: 'B',
  marks: 1,
  negativeMarks: 0,
  difficulty: 'EASY',
  subject: 'Data Structures',
  topic: 'Stacks and Queues',
  explanation: 'A stack pushes and pops from one end — last in, first out.',
}

/** The file a user downloads and fills in. */
export const SAMPLE_FILE = {
  questions: [
    SAMPLE_QUESTION,
    {
      ...SAMPLE_QUESTION,
      questionText: 'What is the average search time of a hash table?',
      options: [
        { id: 'A', text: 'O(n)' },
        { id: 'B', text: 'O(log n)' },
        { id: 'C', text: 'O(1)' },
        { id: 'D', text: 'O(n^2)' },
      ],
      correctOptionId: 'C',
      difficulty: 'MEDIUM',
      topic: 'Hashing',
      explanation: 'A good hash function keeps every lookup constant time.',
    },
  ],
}

/** Fields the validator rejects when missing — shown next to the importer. */
export const REQUIRED_FIELDS = [
  'questionText',
  'options — exactly four, ids A B C D',
  'correctOptionId',
  'marks (1–1000)',
  'subject',
  'topic',
]

/** Saves the template so the user can fill it in offline. */
export function downloadQuestionFormat() {
  const blob = new Blob([`${JSON.stringify(SAMPLE_FILE, null, 2)}\n`], {
    type: 'application/json',
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'question-import-format.json'
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

/** Pretty-printed example for the on-screen help panel. */
export const FORMAT_EXAMPLE = JSON.stringify(SAMPLE_QUESTION, null, 2)

export default { SAMPLE_QUESTION, SAMPLE_FILE, REQUIRED_FIELDS, FORMAT_EXAMPLE, downloadQuestionFormat }
