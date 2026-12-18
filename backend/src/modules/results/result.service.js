import { ApiError } from '../../utils/ApiError.js'
import { logger } from '../../config/logger.js'
import { parsePagination } from '../../utils/pagination.js'
import { recordAudit } from '../audit/audit.service.js'

import { Exam, EXAM_STATUS } from '../exams/exam.model.js'
import { ExamQuestion } from '../exams/examPaper.model.js'
import { assertManageable, findOrFail } from '../exams/exam.service.js'
import { Attempt, ATTEMPT_STATUS } from '../attempts/attempt.model.js'
import { StudentAnswer } from '../attempts/studentAnswer.model.js'
import { User } from '../users/user.model.js'
import { ROLES } from '../users/roles.js'

import { Result } from './result.model.js'
import { gradeAttempt } from './grading.js'
import { notifyStudents, NOTIFICATION_TYPE } from '../notifications/notification.service.js'
import PDFDocument from 'pdfkit'

/**
 * Evaluation & result management (PRD 8.12 / 8.13 / 8.14).
 *
 * Two rules shape this module:
 *   1. the answer key never leaves the server (grading.js is the only reader);
 *   2. publication is a separate, reversible act from evaluation — a marked
 *      paper stays invisible to students until the HOD releases it.
 */

/** Attempts in these states still need marking (or re-marking). */
const UNEVALUATED = [
  ATTEMPT_STATUS.SUBMITTED,
  ATTEMPT_STATUS.EXPIRED,
  ATTEMPT_STATUS.EVALUATION_PENDING,
]

function round2(value) {
  return Math.round(value * 100) / 100
}

async function loadPaper(examId) {
  const rows = await ExamQuestion.find({ examId }).sort({ displayOrder: 1 }).lean()
  if (rows.length === 0) {
    throw ApiError.conflict('This examination has no questions on its paper', 'EMPTY_PAPER')
  }
  return rows
}

/** questionId -> selected option id, for one attempt. */
async function loadAnswerMap(attemptId) {
  const docs = await StudentAnswer.find({ attemptId }).lean()
  const map = {}
  for (const doc of docs) map[doc.questionId.toString()] = doc.selectedOptionId ?? null
  return map
}

/* ------------------------------------------------------------------ */
/* Evaluation (PRD 8.12)                                               */
/* ------------------------------------------------------------------ */

/**
 * Marks one finalised attempt and writes its result document.
 *
 * Idempotent by default: an attempt already marked is left alone, so the
 * submit path and the catch-up sweep can both call this safely. Pass
 * `recalculate: true` to re-grade against the paper as it stands now
 * (PRD 8.13 — "recalculate authorized results ... with an audit trail").
 *
 * @returns {Promise<import('mongoose').Document|null>} the result
 */
export async function evaluateAttempt(attempt, context = {}) {
  const { recalculate = false, auth = null, req = null } = context

  const existing = await Result.findOne({ attemptId: attempt._id })
  if (existing && !recalculate && attempt.status === ATTEMPT_STATUS.EVALUATED) {
    return existing
  }

  const exam = await Exam.findById(attempt.examId)
  if (!exam) throw ApiError.notFound('Examination not found')

  const rows = await loadPaper(exam._id)
  const answers = await loadAnswerMap(attempt._id)

  const grade = gradeAttempt({
    paper: rows.map((row) => ({
      questionId: row.questionId.toString(),
      marks: row.marks,
      negativeMarks: row.negativeMarks ?? 0,
      correctOptionId: row.questionSnapshot?.correctOptionId ?? null,
    })),
    answers,
    totalMarks: exam.totalMarks,
    passingMarks: exam.passingMarks,
    negativeMarkingEnabled: Boolean(exam.negativeMarkingEnabled),
  })

  // `penaltyTotal` is diagnostic only — it is not a stored field.
  const { penaltyTotal, ...marks } = grade

  const now = new Date()
  // Recalculation must never silently un-publish what the HOD already released.
  const publishedAt = existing?.publishedAt ?? (exam.resultVisibility === 'IMMEDIATE' ? now : null)

  const result = await Result.findOneAndUpdate(
    { attemptId: attempt._id },
    {
      $set: {
        examId: exam._id,
        studentId: attempt.studentId,
        ...marks,
        publishedAt,
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true, timestamps: true },
  )

  await Attempt.updateOne(
    { _id: attempt._id, status: { $in: [...UNEVALUATED, ATTEMPT_STATUS.EVALUATED] } },
    { $set: { status: ATTEMPT_STATUS.EVALUATED, obtainedMarks: marks.obtainedMarks } },
  )

  if (recalculate && auth) {
    await recordAudit({
      actorId: auth.userId,
      actorRole: auth.role,
      action: 'RESULT_RECALCULATED',
      targetType: 'result',
      targetId: result._id,
      metadata: {
        examId: exam._id.toString(),
        attemptId: attempt._id.toString(),
        before: existing ? { obtainedMarks: existing.obtainedMarks, percentage: existing.percentage } : null,
        after: { obtainedMarks: marks.obtainedMarks, percentage: marks.percentage },
        penaltyTotal,
      },
      req,
    })
  }

  return result
}

/**
 * Called from the submission and expiry paths. Never throws.
 *
 * The submission is already durable at this point, so a marking failure must
 * not undo it: the attempt is parked in EVALUATION_PENDING and the
 * `POST /exams/:id/results/evaluate` sweep re-runs it. Returns the attempt as
 * it now stands so callers report the honest status.
 */
export async function evaluateAfterFinalisation(attempt, context = {}) {
  try {
    await evaluateAttempt(attempt, context)
  } catch (error) {
    logger.error({ err: error, attemptId: String(attempt._id) }, 'Automatic evaluation failed')
    await Attempt.updateOne(
      { _id: attempt._id, status: { $in: UNEVALUATED } },
      { $set: { status: ATTEMPT_STATUS.EVALUATION_PENDING } },
    )
  }
  return (await Attempt.findById(attempt._id)) ?? attempt
}

/**
 * Marks every finalised attempt of an examination (PRD 8.11 catch-up and
 * 8.13 recalculation). Per-attempt failures are collected rather than thrown
 * so one malformed attempt cannot block the rest of the batch.
 */
export async function evaluateExam(examId, auth, req, { recalculate = false } = {}) {
  const exam = await findOrFail(examId)
  assertManageable(exam, auth)

  const statusFilter = recalculate ? [...UNEVALUATED, ATTEMPT_STATUS.EVALUATED] : UNEVALUATED
  const attempts = await Attempt.find({ examId: exam._id, status: { $in: statusFilter } })

  let evaluated = 0
  const failed = []
  for (const attempt of attempts) {
    try {
      await evaluateAttempt(attempt, { recalculate, auth, req })
      evaluated += 1
    } catch (error) {
      failed.push({ attemptId: String(attempt._id), message: error?.message ?? 'Unknown error' })
      logger.error({ err: error, attemptId: String(attempt._id) }, 'Result evaluation failed')
    }
  }

  const totalResults = await Result.countDocuments({ examId: exam._id })
  const stillPending = await Attempt.countDocuments({ examId: exam._id, status: { $in: UNEVALUATED } })

  if (evaluated > 0 || recalculate) {
    await recordAudit({
      actorId: auth.userId,
      actorRole: auth.role,
      action: recalculate ? 'RESULTS_RECALCULATED' : 'RESULTS_EVALUATED',
      targetType: 'exam',
      targetId: exam._id,
      metadata: { evaluated, totalResults, stillPending, recalculate, failed: failed.length },
      req,
    })
  }

  return { examId: exam._id.toString(), evaluated, totalResults, stillPending, failed }
}

/* ------------------------------------------------------------------ */
/* Staff views (PRD 8.13)                                              */
/* ------------------------------------------------------------------ */

/**
 * Examination-wise results with the reporting statistics PRD 8.13 asks for:
 * highest, lowest, average, pass percentage and student rankings.
 *
 * Ranking is competition-style (1, 1, 3) and computed across the whole
 * examination *before* semester/section filtering, so a section view still
 * shows each student's true position rather than a local one.
 */
export async function listResults(auth, examId, query = {}) {
  const exam = await findOrFail(examId)
  assertManageable(exam, auth)

  const results = await Result.find({ examId: exam._id })
    .sort({ obtainedMarks: -1, percentage: -1, createdAt: 1 })
    .lean()

  const studentIds = results.map((row) => row.studentId)
  const students = studentIds.length
    ? await User.find({ _id: { $in: studentIds } })
        .select('name rollNumber email semester section')
        .lean()
    : []
  const byId = new Map(students.map((student) => [student._id.toString(), student]))

  let rank = 0
  let previousMarks = null
  const ranked = results.map((result, index) => {
    if (result.obtainedMarks !== previousMarks) {
      rank = index + 1
      previousMarks = result.obtainedMarks
    }
    const student = byId.get(result.studentId.toString()) ?? null
    return {
      id: result._id.toString(),
      attemptId: result.attemptId.toString(),
      studentId: result.studentId.toString(),
      student: student
        ? {
            name: student.name,
            rollNumber: student.rollNumber ?? null,
            email: student.email,
            semester: student.semester ?? null,
            section: student.section ?? null,
          }
        : null,
      rank,
      totalQuestions: result.totalQuestions,
      attemptedQuestions: result.attemptedQuestions,
      correctAnswers: result.correctAnswers,
      incorrectAnswers: result.incorrectAnswers,
      unanswered: result.unanswered,
      obtainedMarks: result.obtainedMarks,
      totalMarks: result.totalMarks,
      percentage: result.percentage,
      resultStatus: result.resultStatus,
      publishedAt: result.publishedAt ? result.publishedAt.toISOString() : null,
      createdAt: result.createdAt,
    }
  })

  const semester = query.semester ? Number(query.semester) : null
  const section = query.section ? String(query.section).toUpperCase() : null
  const filtered = ranked.filter((row) => {
    if (semester && row.student?.semester !== semester) return false
    if (section && row.student?.section !== section) return false
    return true
  })

  const marks = filtered.map((row) => row.obtainedMarks)
  const passCount = filtered.filter((row) => row.resultStatus === 'PASS').length

  const stats = {
    students: filtered.length,
    evaluated: filtered.length,
    highest: marks.length ? Math.max(...marks) : null,
    lowest: marks.length ? Math.min(...marks) : null,
    average: marks.length ? round2(marks.reduce((sum, value) => sum + value, 0) / marks.length) : null,
    passCount,
    failCount: filtered.length - passCount,
    passPercentage: filtered.length ? round2((passCount / filtered.length) * 100) : 0,
    published: filtered.filter((row) => row.publishedAt).length,
    held: filtered.filter((row) => !row.publishedAt).length,
    resultStatus: exam.status,
  }

  const { page, limit, skip } = parsePagination(query, { defaultLimit: 50, maxLimit: 200 })

  return {
    items: filtered.slice(skip, skip + limit),
    total: filtered.length,
    page,
    limit,
    stats,
    exam: {
      id: exam._id.toString(),
      title: exam.title,
      totalMarks: exam.totalMarks,
      passingMarks: exam.passingMarks,
      status: exam.status,
      resultVisibility: exam.resultVisibility,
    },
  }
}

/**
 * Question-wise response analysis (PRD 8.13) — how the cohort actually
 * answered, which is what makes a paper reviewable rather than just scored.
 */
export async function questionAnalysis(auth, examId) {
  const exam = await findOrFail(examId)
  assertManageable(exam, auth)

  const rows = await loadPaper(exam._id)

  const evaluated = await Attempt.find({ examId: exam._id, status: ATTEMPT_STATUS.EVALUATED })
    .select('_id')
    .lean()
  const attemptIds = evaluated.map((attempt) => attempt._id)

  const responses = attemptIds.length
    ? await StudentAnswer.aggregate([
        { $match: { attemptId: { $in: attemptIds } } },
        { $group: { _id: { questionId: '$questionId', optionId: '$selectedOptionId' }, count: { $sum: 1 } } },
      ])
    : []

  const perQuestion = new Map()
  for (const entry of responses) {
    const key = String(entry._id.questionId)
    if (!perQuestion.has(key)) perQuestion.set(key, new Map())
    const optionId = entry._id.optionId == null ? null : String(entry._id.optionId)
    perQuestion.get(key).set(optionId, entry.count)
  }

  const students = attemptIds.length
  const questions = rows.map((row, index) => {
    const snapshot = row.questionSnapshot ?? {}
    const counts = perQuestion.get(row.questionId.toString()) ?? new Map()

    let answered = 0
    let correct = 0
    for (const [optionId, count] of counts) {
      if (optionId == null) continue
      answered += count
      if (optionId === snapshot.correctOptionId) correct = count
    }

    const optionBreakdown = (snapshot.options ?? []).map((option) => {
      const count = counts.get(option.id) ?? 0
      return {
        optionId: option.id,
        text: option.text ?? '',
        count,
        percentage: students ? round2((count / students) * 100) : 0,
        isCorrect: option.id === snapshot.correctOptionId,
      }
    })

    return {
      number: index + 1,
      questionId: row.questionId.toString(),
      text: snapshot.questionText ?? '',
      subject: snapshot.subject ?? '',
      topic: snapshot.topic ?? '',
      difficulty: snapshot.difficulty ?? 'MEDIUM',
      marks: row.marks,
      negativeMarks: row.negativeMarks ?? 0,
      students,
      answered,
      correct,
      incorrect: answered - correct,
      unanswered: students - answered,
      correctRate: students ? round2((correct / students) * 100) : 0,
      optionBreakdown,
    }
  })

  return {
    exam: { id: exam._id.toString(), title: exam.title, status: exam.status },
    students,
    questions,
  }
}

/* ------------------------------------------------------------------ */
/* Publication (PRD 8.13)                                              */
/* ------------------------------------------------------------------ */

/**
 * Releases results to students. HOD only.
 *
 * The paper must be fully marked before anything is released: a partially
 * marked examination would show some students their score and others nothing.
 */
export async function publishResults(examId, auth, req) {
  if (auth.role !== ROLES.HOD) {
    throw ApiError.forbidden('Only the HOD can publish results')
  }

  const exam = await findOrFail(examId)
  assertManageable(exam, auth)

  // A window that has closed can be completed as part of this action; a
  // running examination can never have its results released.
  if (exam.status === EXAM_STATUS.LIVE || exam.status === EXAM_STATUS.PAUSED) {
    if (exam.endTime.getTime() > Date.now()) {
      throw ApiError.badRequest(
        'This examination is still running. Complete it before releasing results.',
        'EXAM_NOT_COMPLETED',
        { status: exam.status },
      )
    }
    await Exam.updateOne(
      { _id: exam._id, status: exam.status },
      { $set: { status: EXAM_STATUS.COMPLETED }, $inc: { revision: 1 } },
    )
    exam.status = EXAM_STATUS.COMPLETED
  }

  if (exam.status !== EXAM_STATUS.COMPLETED && exam.status !== EXAM_STATUS.RESULTS_PUBLISHED) {
    throw ApiError.badRequest(
      `Results can only be released for a completed examination (this one is ${exam.status}).`,
      'EXAM_NOT_COMPLETED',
      { status: exam.status },
    )
  }

  // Sweep: expire anything past its deadline, then mark everything.
  const stale = await Attempt.find({ examId: exam._id, status: ATTEMPT_STATUS.IN_PROGRESS })
  for (const attempt of stale) {
    if (attempt.expiresAt.getTime() > Date.now()) continue
    await Attempt.updateOne(
      { _id: attempt._id, status: ATTEMPT_STATUS.IN_PROGRESS },
      { $set: { status: ATTEMPT_STATUS.EXPIRED, submittedAt: attempt.expiresAt, submissionReason: 'EXPIRED' } },
    )
  }

  const stillRunning = await Attempt.countDocuments({
    examId: exam._id,
    status: ATTEMPT_STATUS.IN_PROGRESS,
  })
  if (stillRunning > 0) {
    throw ApiError.conflict(
      `${stillRunning} attempt${stillRunning === 1 ? ' is' : 's are'} still in progress.`,
      'ATTEMPTS_IN_PROGRESS',
      { stillRunning },
    )
  }

  await evaluateExam(exam._id.toString(), auth, req)

  const unmarked = await Attempt.countDocuments({
    examId: exam._id,
    status: { $in: UNEVALUATED },
  })
  if (unmarked > 0) {
    throw ApiError.conflict(
      `${unmarked} attempt${unmarked === 1 ? ' could not be' : 's could not be'} marked. Fix those before publishing.`,
      'RESULTS_INCOMPLETE',
      { unmarked },
    )
  }

  const now = new Date()
  const release = await Result.updateMany(
    { examId: exam._id, publishedAt: null },
    { $set: { publishedAt: now } },
  )

  if (exam.status === EXAM_STATUS.COMPLETED) {
    await Exam.updateOne(
      { _id: exam._id, status: EXAM_STATUS.COMPLETED },
      { $set: { status: EXAM_STATUS.RESULTS_PUBLISHED, resultsPublishedAt: now }, $inc: { revision: 1 } },
    )
  }

  await recordAudit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'RESULTS_PUBLISHED',
    targetType: 'exam',
    targetId: exam._id,
    metadata: { released: release.modifiedCount, title: exam.title },
    req,
  })

  // PRD 8.15 — the release itself is the news. Guarded inside, and upserted
  // against {userId, type, examId}, so holding and re-releasing results
  // cannot tell a student the same thing twice.
  await notifyStudents(exam, NOTIFICATION_TYPE.RESULTS_PUBLISHED)

  return {
    examId: exam._id.toString(),
    released: release.modifiedCount,
    totalResults: await Result.countDocuments({ examId: exam._id }),
    publishedAt: now.toISOString(),
    status: EXAM_STATUS.RESULTS_PUBLISHED,
  }
}

/** Pulls results back out of student view. HOD only, and reversible. */
export async function holdResults(examId, auth, req) {
  if (auth.role !== ROLES.HOD) {
    throw ApiError.forbidden('Only the HOD can hold results')
  }

  const exam = await findOrFail(examId)
  assertManageable(exam, auth)

  const held = await Result.updateMany(
    { examId: exam._id, publishedAt: { $ne: null } },
    { $set: { publishedAt: null } },
  )

  if (exam.status === EXAM_STATUS.RESULTS_PUBLISHED) {
    await Exam.updateOne(
      { _id: exam._id, status: EXAM_STATUS.RESULTS_PUBLISHED },
      { $set: { status: EXAM_STATUS.COMPLETED }, $inc: { revision: 1 } },
    )
  }

  await recordAudit({
    actorId: auth.userId,
    actorRole: auth.role,
    action: 'RESULTS_HELD',
    targetType: 'exam',
    targetId: exam._id,
    metadata: { held: held.modifiedCount, title: exam.title },
    req,
  })

  return {
    examId: exam._id.toString(),
    held: held.modifiedCount,
    totalResults: await Result.countDocuments({ examId: exam._id }),
    status: EXAM_STATUS.COMPLETED,
  }
}

/* ------------------------------------------------------------------ */
/* Export (PRD 8.14)                                                   */
/* ------------------------------------------------------------------ */

function csvCell(value) {
  if (value == null) return ''
  const text = String(value)
  // A leading =, +, - or @ makes spreadsheets treat the cell as a formula.
  const safe = /^[=+\-@]/.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}

/** Full result sheet as CSV — no pagination, because it is a document. */
export async function exportResults(auth, examId) {
  const { items, stats, exam } = await listResults(auth, examId, { limit: 200 })

  const header = [
    'Rank',
    'Roll Number',
    'Name',
    'Email',
    'Semester',
    'Section',
    'Total Questions',
    'Attempted',
    'Correct',
    'Incorrect',
    'Unanswered',
    'Obtained Marks',
    'Total Marks',
    'Percentage',
    'Result',
    'Published At',
  ]

  const lines = [header.map(csvCell).join(',')]
  for (const row of items) {
    lines.push(
      [
        row.rank,
        row.student?.rollNumber ?? '',
        row.student?.name ?? '',
        row.student?.email ?? '',
        row.student?.semester ?? '',
        row.student?.section ?? '',
        row.totalQuestions,
        row.attemptedQuestions,
        row.correctAnswers,
        row.incorrectAnswers,
        row.unanswered,
        row.obtainedMarks,
        row.totalMarks,
        row.percentage,
        row.resultStatus,
        row.publishedAt ?? 'HELD',
      ]
        .map(csvCell)
        .join(','),
    )
  }

  const filename = `${exam.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-results.csv`
  return { csv: lines.join('\r\n'), filename, stats }
}

/* ------------------------------------------------------------------ */
/* Export — PDF (every student of the cohort in one document)          */
/* ------------------------------------------------------------------ */

/**
 * Helvetica ships as WinAnsi, so anything outside that table (curly quotes
 * from a pasted question title, a non-Latin name) would either render as
 * garbage or abort the document mid-write. Common typographic characters are
 * folded to their ASCII twin and the rest is dropped.
 */
function pdfText(value) {
  if (value == null) return ''
  const folded = {
    '\u2013': '-',
    '\u2014': '-',
    '\u2018': "'",
    '\u2019': "'",
    '\u201C': '"',
    '\u201D': '"',
    '\u2022': '-',
    '\u2026': '...',
    '\u00A0': ' ',
  }
  return String(value)
    .replace(/[\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u00A0]/g, (ch) => folded[ch])
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
}

/** Cuts a value so a single-line cell cannot spill into the next column. */
function fit(value, maxChars) {
  const text = pdfText(value)
  return text.length <= maxChars ? text : `${text.slice(0, Math.max(0, maxChars - 3))}...`
}

const PDF_COLUMNS = [
  { label: '#', width: 40, align: 'right', max: 4 },
  { label: 'Roll Number', width: 120, align: 'left', max: 24 },
  { label: 'Student', width: 280, align: 'left', max: 58 },
  { label: 'Marks', width: 110, align: 'right', max: 14 },
  { label: '%', width: 80, align: 'right', max: 8 },
  { label: 'Result', width: 90, align: 'center', max: 10 },
]

const PDF_ROW_HEIGHT = 20
const PDF_MARGIN = 40

/**
 * Full result sheet as a single PDF — rank, marks, percentage and PASS/FAIL
 * for every student, plus the cohort summary on the first page. A document is
 * never paginated by the API: the HOD downloads one file, not a page of rows.
 */
export async function exportResultsPdf(auth, examId) {
  const { items, stats, exam } = await listResults(auth, examId, { limit: 200 })

  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margin: PDF_MARGIN,
    bufferPages: true,
    info: {
      Title: `${exam.title} - Result Sheet`,
      Author: 'CSE Exam Platform',
      Subject: 'Examination result sheet',
    },
  })

  const chunks = []
  doc.on('data', (chunk) => chunks.push(chunk))
  const finished = new Promise((resolve) => doc.on('end', resolve))

  const left = PDF_MARGIN
  const contentWidth = doc.page.width - PDF_MARGIN * 2
  const bottom = () => doc.page.height - PDF_MARGIN

  let y = PDF_MARGIN

  function ensureSpace(height) {
    if (y + height <= bottom()) return
    doc.addPage()
    y = PDF_MARGIN
  }

  /** Draws one table row and advances `y`. */
  function drawRow(values, { header = false, shade = false, colors = [] } = {}) {
    ensureSpace(PDF_ROW_HEIGHT)

    let x = left
    PDF_COLUMNS.forEach((column, index) => {
      if (header) {
        doc.rect(x, y, column.width, PDF_ROW_HEIGHT).fill('#eef2ff')
      } else if (shade) {
        doc.rect(x, y, column.width, PDF_ROW_HEIGHT).fill('#f8fafc')
      }

      const text = fit(values[index], column.max)
      doc
        .font(header ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(header ? 9 : 9.5)
        .fillColor(header ? '#312e81' : (colors[index] ?? '#334155'))
        .text(text, x + 6, y + 5, {
          width: column.width - 12,
          align: column.align,
          lineBreak: false,
        })

      x += column.width
    })

    y += PDF_ROW_HEIGHT
  }

  /* ---------------- Masthead ---------------- */
  doc
    .font('Helvetica-Bold')
    .fontSize(17)
    .fillColor('#0f172a')
    .text(fit(exam.title, 90), left, y, { width: contentWidth, lineBreak: false })
  y += 23

  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor('#475569')
    .text(
      `Result Sheet  ·  ${exam.totalMarks} marks  ·  pass mark ${exam.passingMarks}  ·  ${exam.status}`,
      left,
      y,
      { width: contentWidth, lineBreak: false },
    )
  y += 15

  doc
    .fontSize(9)
    .fillColor('#64748b')
    .text(
      `Generated ${new Date().toISOString().replace('T', ' ').slice(0, 19)} UTC  ·  ${stats.students} students appeared`,
      left,
      y,
      { width: contentWidth, lineBreak: false },
    )
  y += 20

  /* ---------------- Cohort summary ---------------- */
  const summary = [
    ['Appeared', stats.students],
    ['Passed', stats.passCount],
    ['Failed', stats.failCount],
    ['Pass percentage', `${stats.passPercentage}%`],
    ['Highest', stats.highest ?? '-'],
    ['Lowest', stats.lowest ?? '-'],
    ['Average', stats.average ?? '-'],
  ]
  const boxWidth = contentWidth / summary.length
  const boxHeight = 42

  summary.forEach(([label, value], index) => {
    const x = left + boxWidth * index
    doc.rect(x, y, boxWidth - 6, boxHeight).fill(index === 2 && stats.failCount > 0 ? '#fff1f2' : '#f8fafc')
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#64748b')
      .text(String(label).toUpperCase(), x + 8, y + 8, { width: boxWidth - 22, lineBreak: false })
    doc
      .font('Helvetica-Bold')
      .fontSize(14)
      .fillColor(index === 1 ? '#047857' : index === 2 && stats.failCount > 0 ? '#be123c' : '#0f172a')
      .text(String(value), x + 8, y + 21, { width: boxWidth - 22, lineBreak: false })
  })
  y += boxHeight + 16

  /* ---------------- Marks table ---------------- */
  drawRow(PDF_COLUMNS.map((column) => column.label), { header: true })

  if (items.length === 0) {
    doc
      .font('Helvetica-Oblique')
      .fontSize(10)
      .fillColor('#64748b')
      .text('No results to report yet — evaluate the attempts first.', left, y + 8, {
        width: contentWidth,
      })
    y += 28
  }

  items.forEach((row, index) => {
    const passed = row.resultStatus === 'PASS'
    drawRow(
      [
        row.rank,
        row.student?.rollNumber ?? '-',
        row.student?.name ?? 'Unknown student',
        `${row.obtainedMarks} / ${row.totalMarks}`,
        `${row.percentage}`,
        passed ? 'PASS' : 'FAIL',
      ],
      {
        shade: index % 2 === 1,
        colors: [null, null, null, null, null, passed ? '#047857' : '#be123c'],
      },
    )
  })

  /* ---------------- Page numbers ---------------- */
  const range = doc.bufferedPageRange()
  for (let pageIndex = range.start; pageIndex < range.start + range.count; pageIndex += 1) {
    doc.switchToPage(pageIndex)
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#94a3b8')
      .text(
        `Page ${pageIndex - range.start + 1} of ${range.count}  ·  CSE Exam Platform`,
        left,
        doc.page.height - PDF_MARGIN + 6,
        { width: contentWidth, align: 'center', lineBreak: false },
      )
  }

  doc.end()
  await finished

  const filename = `${exam.title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-results.pdf`
  return { pdf: Buffer.concat(chunks), filename, stats }
}

/* ------------------------------------------------------------------ */
/* Student views (PRD 8.13 — "students access their own results        */
/* after publication")                                                 */
/* ------------------------------------------------------------------ */

/** Every published result belonging to the signed-in student. */
export async function listMine(auth, query = {}) {
  const results = await Result.find({ studentId: auth.userId, publishedAt: { $ne: null } })
    .sort({ publishedAt: -1 })
    .lean()

  if (results.length === 0) return { items: [], total: 0 }

  const exams = await Exam.find({
    _id: { $in: results.map((row) => row.examId) },
    // A cancelled examination has no result, whatever the row still says.
    status: { $ne: EXAM_STATUS.CANCELLED },
  })
    .select('title totalMarks passingMarks startTime endTime status')
    .lean()
  const examById = new Map(exams.map((exam) => [exam._id.toString(), exam]))

  const items = results
    .filter((result) => examById.has(result.examId.toString()))
    .map((result) => {
    const exam = examById.get(result.examId.toString())
    return {
      id: result._id.toString(),
      examId: result.examId.toString(),
      title: exam?.title ?? 'Examination',
      startTime: exam?.startTime?.toISOString() ?? null,
      endTime: exam?.endTime?.toISOString() ?? null,
      totalQuestions: result.totalQuestions,
      attemptedQuestions: result.attemptedQuestions,
      correctAnswers: result.correctAnswers,
      incorrectAnswers: result.incorrectAnswers,
      unanswered: result.unanswered,
      obtainedMarks: result.obtainedMarks,
      totalMarks: result.totalMarks,
      percentage: result.percentage,
      resultStatus: result.resultStatus,
      passingMarks: exam?.passingMarks ?? null,
      publishedAt: result.publishedAt.toISOString(),
    }
  })

  const { page, limit, skip } = parsePagination(query, { defaultLimit: 20, maxLimit: 100 })
  return { items: items.slice(skip, skip + limit), total: items.length, page, limit }
}

/**
 * One published result with the student's own recorded answers.
 *
 * Deliberately withholds `correctOptionId` and any per-question verdict:
 * PRD 8.12 states students must never receive correct-answer information
 * through normal examination APIs. What they get instead is their score, the
 * aggregate breakdown, their rank and exactly what they recorded — enough to
 * understand the outcome without turning the API into an answer key.
 */
export async function getMine(auth, resultId) {
  const result = await Result.findOne({ _id: resultId, studentId: auth.userId }).lean()
  if (!result) throw ApiError.notFound('Result not found')
  if (!result.publishedAt) {
    throw ApiError.forbidden('These results have not been published yet', 'RESULTS_NOT_PUBLISHED')
  }

  const [exam, attempt, rows, answerDocs] = await Promise.all([
    Exam.findById(result.examId).select('title totalMarks passingMarks startTime endTime status instructions'),
    Attempt.findById(result.attemptId).select('startedAt submittedAt submissionReason status'),
    ExamQuestion.find({ examId: result.examId }).sort({ displayOrder: 1 }).lean(),
    StudentAnswer.find({ attemptId: result.attemptId }).lean(),
  ])
  if (!exam || exam.status === EXAM_STATUS.CANCELLED) throw ApiError.notFound('Result not found')

  const answerByQuestion = new Map(answerDocs.map((doc) => [doc.questionId.toString(), doc]))

  // Rank among everyone whose results are out for this examination.
  const ahead = await Result.countDocuments({
    examId: result.examId,
    publishedAt: { $ne: null },
    obtainedMarks: { $gt: result.obtainedMarks },
  })
  const publishedCount = await Result.countDocuments({
    examId: result.examId,
    publishedAt: { $ne: null },
  })

  const answers = rows.map((row, index) => {
    const doc = answerByQuestion.get(row.questionId.toString())
    return {
      number: index + 1,
      questionId: row.questionId.toString(),
      text: row.questionSnapshot?.questionText ?? '',
      marks: row.marks,
      selectedOptionId: doc?.selectedOptionId ?? null,
      options: (row.questionSnapshot?.options ?? []).map((option) => ({
        id: option.id,
        text: option.text ?? '',
      })),
      answeredAt: doc?.answeredAt?.toISOString() ?? null,
      // No correctOptionId, no explanation, no per-question verdict.
    }
  })

  return {
    id: result._id.toString(),
    examId: result.examId.toString(),
    attemptId: result.attemptId.toString(),
    exam: {
      title: exam.title,
      startTime: exam.startTime.toISOString(),
      endTime: exam.endTime.toISOString(),
      status: exam.status,
      passingMarks: exam.passingMarks,
    },
    attempt: attempt
      ? {
          startedAt: attempt.startedAt?.toISOString() ?? null,
          submittedAt: attempt.submittedAt?.toISOString() ?? null,
          submissionReason: attempt.submissionReason ?? null,
          status: attempt.status,
        }
      : null,
    totalQuestions: result.totalQuestions,
    attemptedQuestions: result.attemptedQuestions,
    correctAnswers: result.correctAnswers,
    incorrectAnswers: result.incorrectAnswers,
    unanswered: result.unanswered,
    obtainedMarks: result.obtainedMarks,
    totalMarks: result.totalMarks,
    percentage: result.percentage,
    resultStatus: result.resultStatus,
    rank: ahead + 1,
    publishedCount,
    publishedAt: result.publishedAt.toISOString(),
    answers,
  }
}

export default {
  evaluateAttempt,
  evaluateAfterFinalisation,
  evaluateExam,
  listResults,
  questionAnalysis,
  publishResults,
  holdResults,
  exportResults,
  listMine,
  getMine,
}
