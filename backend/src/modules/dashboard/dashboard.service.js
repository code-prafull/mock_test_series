import { User } from '../users/user.model.js'
import { ROLES } from '../users/roles.js'
import { Exam } from '../exams/exam.model.js'
import { Question } from '../questions/question.model.js'
import { Result, RESULT_STATUS } from '../results/result.model.js'
import { Attempt, ATTEMPT_STATUS } from '../attempts/attempt.model.js'
import { AuditLog } from '../audit/audit.model.js'

/**
 * HOD overview (PRD 8.2) — the numbers the department head opens the app for.
 *
 * Everything is counted from the collections in parallel; no endpoint on the
 * client stitches this together, because four round trips that can disagree
 * by a second make a dashboard look broken when it is merely loaded.
 */
export async function hodOverview() {
  const [
    studentsTotal,
    studentsActive,
    facultyTotal,
    facultyActive,
    hodCount,
    examStatusRows,
    questionCount,
    inProgressAttempts,
    resultStatusRows,
    publishedResults,
    recentAudit,
  ] = await Promise.all([
    User.countDocuments({ role: ROLES.STUDENT }),
    User.countDocuments({ role: ROLES.STUDENT, isActive: true }),
    User.countDocuments({ role: ROLES.FACULTY }),
    User.countDocuments({ role: ROLES.FACULTY, isActive: true }),
    User.countDocuments({ role: ROLES.HOD }),
    Exam.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    Question.countDocuments({}),
    Attempt.countDocuments({ status: ATTEMPT_STATUS.IN_PROGRESS }),
    Result.aggregate([{ $group: { _id: '$resultStatus', count: { $sum: 1 } } }]),
    Result.countDocuments({ publishedAt: { $ne: null } }),
    AuditLog.find({})
      .populate('actorId', 'name email role')
      .sort({ createdAt: -1 })
      .limit(8)
      .lean(),
  ])

  const byStatus = {}
  for (const row of examStatusRows) byStatus[row._id] = row.count

  const resultByStatus = {}
  for (const row of resultStatusRows) resultByStatus[row._id] = row.count

  const resultsTotal = Object.values(resultByStatus).reduce((sum, n) => sum + n, 0)
  const passed = resultByStatus[RESULT_STATUS.PASS] ?? 0

  return {
    students: { total: studentsTotal, active: studentsActive },
    faculty: { total: facultyTotal, active: facultyActive, heads: hodCount },
    exams: {
      total: examStatusRows.reduce((sum, row) => sum + row.count, 0),
      byStatus,
    },
    questions: questionCount,
    attempts: { inProgress: inProgressAttempts },
    results: {
      total: resultsTotal,
      published: publishedResults,
      passed,
      failed: resultByStatus[RESULT_STATUS.FAIL] ?? 0,
      /** Null rather than 0 when nothing has been evaluated yet. */
      passPercentage: resultsTotal === 0 ? null : Math.round((passed / resultsTotal) * 100),
    },
    recentActivity: recentAudit.map((row) => {
      const actor = row.actorId
      return {
        id: row._id.toString(),
        action: row.action,
        targetType: row.targetType,
        actorName: actor ? actor.name : row.actorRole ?? 'SYSTEM',
        createdAt: row.createdAt ? row.createdAt.toISOString() : null,
      }
    }),
    generatedAt: new Date().toISOString(),
  }
}

export default { hodOverview }
