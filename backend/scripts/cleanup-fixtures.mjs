// Loads and validates backend/.env, same as the server does.
import '../src/config/env.js'
import { connectDatabase, disconnectDatabase } from '../src/config/db.js'
import { Exam } from '../src/modules/exams/exam.model.js'
import { ExamQuestion } from '../src/modules/exams/examPaper.model.js'
import { Attempt } from '../src/modules/attempts/attempt.model.js'
import { StudentAnswer } from '../src/modules/attempts/studentAnswer.model.js'
import { Result } from '../src/modules/results/result.model.js'
import { Notification } from '../src/modules/notifications/notification.model.js'
import { AuditLog } from '../src/modules/audit/audit.model.js'

/**
 * Removes the regression-test fixtures the phase suites leave behind
 * ("Phase 4 paper fixture", "Phase 5 expiry fixture", …) together with every
 * record that hangs off them: paper rows, attempts and their answers,
 * results, notifications and audit entries.
 *
 * Dry run by default — pass --apply to actually delete:
 *   node scripts/cleanup-fixtures.mjs          # report only
 *   node scripts/cleanup-fixtures.mjs --apply  # delete
 */

const APPLY = process.argv.includes('--apply')
const PATTERN = /fixture/i

await connectDatabase()

const exams = await Exam.find({ title: PATTERN }, { _id: 1, title: 1, status: 1 }).lean()
const examIds = exams.map((exam) => exam._id)
const examIdStrings = examIds.map(String)

console.log(`${APPLY ? 'DELETING' : 'found'} fixture examinations: ${examIds.length}`)
for (const exam of exams.slice(0, 10)) console.log(`  - ${exam.status} · ${exam.title}`)
if (exams.length > 10) console.log(`  … and ${exams.length - 10} more`)

if (examIds.length === 0) {
  await disconnectDatabase()
  process.exit(0)
}

const attempts = await Attempt.find({ examId: { $in: examIds } }, { _id: 1 }).lean()
const attemptIds = attempts.map((attempt) => attempt._id)

/** Label, model and filter for every collection that hangs off an exam. */
const collections = () => [
  [
    'audit logs',
    AuditLog,
    { $or: [{ targetId: { $in: examIdStrings } }, { 'metadata.examId': { $in: examIds } }] },
  ],
  ['notifications', Notification, { examId: { $in: examIds } }],
  ['results', Result, { examId: { $in: examIds } }],
  ['student answers', StudentAnswer, { attemptId: { $in: attemptIds } }],
  ['attempts', Attempt, { examId: { $in: examIds } }],
  ['paper questions', ExamQuestion, { examId: { $in: examIds } }],
  ['examinations', Exam, { _id: { $in: examIds } }],
]

if (!APPLY) {
  const counts = await Promise.all(
    collections().map(async ([label, model, filter]) => [label, await model.countDocuments(filter)]),
  )
  console.log('\nwould remove:')
  for (const [label, count] of counts) console.log(`  ${label.padEnd(18)} ${count}`)
  console.log('\ndry run — re-run with --apply to delete')
  await disconnectDatabase()
  process.exit(0)
}

for (const [label, model, filter] of collections()) {
  const result = await model.deleteMany(filter)
  console.log(`  ${label.padEnd(18)} ${result.deletedCount}`)
}

await disconnectDatabase()
process.exit(0)
