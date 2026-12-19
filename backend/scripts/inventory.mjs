import '../src/config/env.js'
import { connectDatabase, disconnectDatabase } from '../src/config/db.js'
import { Exam } from '../src/modules/exams/exam.model.js'
import { ExamQuestion } from '../src/modules/exams/examPaper.model.js'
import { Question } from '../src/modules/questions/question.model.js'
import { Result } from '../src/modules/results/result.model.js'
import { Attempt } from '../src/modules/attempts/attempt.model.js'

/** Read-only inventory: what old papers and questions are actually in the DB. */

await connectDatabase()

console.log('== EXAMS (newest first) ==')
const exams = await Exam.find({}, { title: 1, status: 1, createdAt: 1 })
  .sort({ createdAt: -1 })
  .lean()

for (const exam of exams) {
  const [paper, results] = await Promise.all([
    ExamQuestion.countDocuments({ examId: exam._id }),
    Result.countDocuments({ examId: exam._id }),
  ])
  console.log(
    `  ${String(exam.createdAt).slice(0, 10)} ${exam.status.padEnd(18)} paper:${paper} results:${results} | ${exam.title}`,
  )
}

console.log('\n== QUESTION BANK ==')
console.log('total questions:', await Question.countDocuments({}))

const bySubject = await Question.aggregate([
  {
    $group: {
      _id: '$subject',
      n: { $sum: 1 },
      first: { $min: '$createdAt' },
      last: { $max: '$createdAt' },
    },
  },
  { $sort: { n: -1 } },
])
for (const row of bySubject) {
  console.log(
    `  ${String(row.first).slice(0, 10)} -> ${String(row.last).slice(0, 10)} | ${row.n} | ${row._id}`,
  )
}

console.log('\n== TOTALS ==')
console.log('attempts:', await Attempt.countDocuments({}), '| results:', await Result.countDocuments({}))

await disconnectDatabase()
process.exit(0)
