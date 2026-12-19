import '../src/config/env.js'
import { connectDatabase, disconnectDatabase } from '../src/config/db.js'
import { Exam, EXAM_STATUS } from '../src/modules/exams/exam.model.js'
import { ExamQuestion } from '../src/modules/exams/examPaper.model.js'
import { Question } from '../src/modules/questions/question.model.js'
import { Attempt } from '../src/modules/attempts/attempt.model.js'
import { StudentAnswer } from '../src/modules/attempts/studentAnswer.model.js'
import { Result } from '../src/modules/results/result.model.js'
import { Notification } from '../src/modules/notifications/notification.model.js'
import { AuditLog } from '../src/modules/audit/audit.model.js'

/**
 * Clears out the old papers and questions, keeping only what is in play:
 * every examination that is still open (LIVE / PAUSED / SCHEDULED), its
 * paper, its attempts and results, and the bank questions that paper uses.
 *
 * Everything else goes — the finished, cancelled and draft examinations
 * from earlier runs, their papers, attempts, answers, results, notifications
 * and audit entries, plus every bank question no live paper points at.
 *
 * Dry run by default:
 *   node scripts/cleanup-old-data.mjs          # report only
 *   node scripts/cleanup-old-data.mjs --apply  # delete
 */

const APPLY = process.argv.includes('--apply')

await connectDatabase()

const KEEP_STATUSES = [
  EXAM_STATUS.LIVE,
  EXAM_STATUS.PAUSED,
  EXAM_STATUS.SCHEDULED,
]

const keepExams = await Exam.find({ status: { $in: KEEP_STATUSES } }, { _id: 1, title: 1, status: 1 }).lean()
const keepIds = keepExams.map((exam) => exam._id)
const dropExams = await Exam.find({ _id: { $nin: keepIds } }, { _id: 1, title: 1, status: 1 }).lean()
const dropIds = dropExams.map((exam) => exam._id)
const dropIdStrings = dropIds.map(String)

console.log(`${APPLY ? 'DELETING' : 'found'} old examinations: ${dropIds.length}`)
for (const exam of dropExams) console.log(`  - ${exam.status.padEnd(18)} ${exam.title}`)
console.log('keeping open examinations:')
for (const exam of keepExams) console.log(`  + ${exam.status.padEnd(18)} ${exam.title}`)

if (dropIds.length === 0) {
  console.log('\nnothing old to remove — only open examinations remain')
}

const attempts = await Attempt.find({ examId: { $in: dropIds } }, { _id: 1 }).lean()
const attemptIds = attempts.map((attempt) => attempt._id)

// Everything that still exists, so orphans left by earlier clean-ups go too.
const allExamIds = [...keepIds, ...dropIds]
const allAttempts = await Attempt.find({}, { _id: 1 }).lean()
const allAttemptIds = allAttempts.map((attempt) => attempt._id)

/** Of an exam-owned collection: belongs to a dead exam, or to no exam at all. */
const goneExam = (field = 'examId') => ({
  $or: [{ [field]: { $in: dropIds } }, { [field]: { $nin: allExamIds } }],
})

// Bank questions the surviving papers still use — those are current, not old.
const liveRows = keepIds.length
  ? await ExamQuestion.find({ examId: { $in: keepIds } }, { questionId: 1 }).lean()
  : []
const liveQuestionIds = [...new Set(liveRows.map((row) => String(row.questionId)))]

const questionFilter =
  liveQuestionIds.length > 0
    ? { _id: { $nin: liveQuestionIds } }
    : {}

const targets = [
  [
    'audit logs',
    AuditLog,
    {
      $or: [
        { targetId: { $in: dropIdStrings } },
        { 'metadata.examId': { $in: dropIds } },
        { targetType: 'exam', targetId: { $in: dropIdStrings } },
      ],
    },
  ],
  ['notifications', Notification, goneExam()],
  ['results', Result, goneExam()],
  [
    'student answers',
    StudentAnswer,
    {
      $or: [{ attemptId: { $in: attemptIds } }, { attemptId: { $nin: allAttemptIds } }],
    },
  ],
  ['attempts', Attempt, goneExam()],
  ['paper questions', ExamQuestion, goneExam()],
  ['examinations', Exam, { _id: { $in: dropIds } }],
  // The bank: everything no open paper points at.
  ['bank questions', Question, questionFilter],
]

if (!APPLY) {
  const counts = await Promise.all(
    targets.map(async ([label, model, filter]) => [label, await model.countDocuments(filter)]),
  )
  const bankTotal = await Question.countDocuments({})
  console.log(`\nquestion bank now: ${bankTotal} · kept for open papers: ${liveQuestionIds.length}`)
  console.log('would remove:')
  for (const [label, count] of counts) console.log(`  ${label.padEnd(18)} ${count}`)
  console.log('\ndry run — re-run with --apply to delete')
  await disconnectDatabase()
  process.exit(0)
}

for (const [label, model, filter] of targets) {
  const result = await model.deleteMany(filter)
  console.log(`  ${label.padEnd(18)} ${result.deletedCount}`)
}

await disconnectDatabase()
process.exit(0)
