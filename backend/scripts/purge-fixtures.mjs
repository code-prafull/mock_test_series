/**
 * One-off teardown for leftover Phase 4/5/7 fixtures in the dev database.
 *
 * Phase 7 fixtures that reached RESULTS_PUBLISHED cannot be cancelled (the
 * lifecycle forbids that transition), so their rows can only be removed
 * directly. Run with:  node scripts/purge-fixtures.mjs
 */
import mongoose from 'mongoose'

import '../src/config/env.js'

const PREFIX = /^Phase [457] /

async function main() {
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 15_000 })
  const db = mongoose.connection.db

  const exams = await db.collection('exams').find({ title: PREFIX }).project({ _id: 1 }).toArray()
  const examIds = exams.map((row) => row._id)

  const attempts = examIds.length
    ? await db.collection('attempts').find({ examId: { $in: examIds } }).project({ _id: 1 }).toArray()
    : []
  const attemptIds = attempts.map((row) => row._id)

  let answers = 0
  let attemptRows = 0
  if (attemptIds.length) {
    answers = (await db.collection('studentanswers').deleteMany({ attemptId: { $in: attemptIds } })).deletedCount
    attemptRows = (await db.collection('attempts').deleteMany({ _id: { $in: attemptIds } })).deletedCount
  }

  const results = examIds.length
    ? (await db.collection('results').deleteMany({ examId: { $in: examIds } })).deletedCount
    : 0
  const paperRows = examIds.length
    ? (await db.collection('examquestions').deleteMany({ examId: { $in: examIds } })).deletedCount
    : 0
  const examRows = examIds.length
    ? (await db.collection('exams').deleteMany({ _id: { $in: examIds } })).deletedCount
    : 0

  console.log(
    `purged -> exams:${examRows} attempts:${attemptRows} answers:${answers} results:${results} paperRows:${paperRows}`,
  )
  console.log(`results remaining: ${await db.collection('results').countDocuments({})}`)

  await mongoose.disconnect()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})
