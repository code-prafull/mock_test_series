// One-off: lists every result a student can currently see, to explain a
// global-count assertion failing because of data left over from earlier runs.
import mongoose from 'mongoose'

const { default: env } = await import('../src/config/env.js')
await mongoose.connect(env.MONGODB_URI)

const Results = mongoose.connection.collection('results')
const Exams = mongoose.connection.collection('exams')
const Users = mongoose.connection.collection('users')

const rahul = await Users.findOne({ email: 'rahul@cse.edu' })
const rows = await Results.find({ studentId: rahul._id }).toArray()

console.log(`rahul=${rahul._id}  results=${rows.length}`)
for (const r of rows) {
  const exam = await Exams.findOne({ _id: r.examId }, { projection: { title: 1, status: 1, resultsPublishedAt: 1 } })
  console.log(
    `  ${r.publishedAt ? 'PUBLISHED' : 'held    '}  ${String(r.resultStatus).padEnd(4)} ` +
    `${String(r.obtainedMarks).padStart(2)}/${r.totalMarks}  ${exam?.status}  ${exam?.title}`,
  )
}

await mongoose.disconnect()
