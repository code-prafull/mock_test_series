import { ok } from '../../shared/response.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { validated } from '../../middleware/validate.js'
import * as service from './result.service.js'

/* ---------------- Staff: examination-wise results (PRD 8.13) ---------------- */

/** GET /exams/:examId/results */
export const list = asyncHandler(async (req, res) => {
  const result = await service.listResults(req.auth, req.params.examId, validated(req, 'query'))
  return ok(res, result, 'Results retrieved')
})

/** GET /exams/:examId/results/analysis — question-wise response analysis. */
export const analysis = asyncHandler(async (req, res) => {
  const result = await service.questionAnalysis(req.auth, req.params.examId)
  return ok(res, result, 'Question analysis retrieved')
})

/** POST /exams/:examId/results/evaluate */
export const evaluate = asyncHandler(async (req, res) => {
  const { recalculate } = validated(req, 'body')
  const result = await service.evaluateExam(req.params.examId, req.auth, req, { recalculate })
  return ok(res, result, recalculate ? 'Results recalculated' : 'Results evaluated')
})

/** POST /exams/:examId/results/publish — HOD only. */
export const publish = asyncHandler(async (req, res) => {
  const result = await service.publishResults(req.params.examId, req.auth, req)
  return ok(res, result, 'Results published')
})

/** POST /exams/:examId/results/hold — HOD only. */
export const hold = asyncHandler(async (req, res) => {
  const result = await service.holdResults(req.params.examId, req.auth, req)
  return ok(res, result, 'Results held')
})

/** GET /exams/:examId/results/export — CSV document (PRD 8.14). */
export const exportCsv = asyncHandler(async (req, res) => {
  const { csv, filename, stats } = await service.exportResults(req.auth, req.params.examId)
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
  res.setHeader('X-Result-Stats', JSON.stringify(stats))
  return res.status(200).send(csv)
})

/** GET /exams/:examId/results/export/pdf — every student's marks + PASS/FAIL. */
export const exportResultsPdf = asyncHandler(async (req, res) => {
  const { pdf, filename, stats } = await service.exportResultsPdf(req.auth, req.params.examId)
  res.setHeader('Content-Type', 'application/pdf')
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
  res.setHeader('X-Result-Stats', JSON.stringify(stats))
  return res.status(200).send(pdf)
})

/* ---------------- Student: own results (PRD 8.13) ---------------- */

/** GET /results/mine */
export const mine = asyncHandler(async (req, res) => {
  const result = await service.listMine(req.auth, validated(req, 'query'))
  return ok(res, result, 'Your results retrieved')
})

/** GET /results/:resultId — own result only. */
export const getMine = asyncHandler(async (req, res) => {
  const result = await service.getMine(req.auth, req.params.resultId)
  return ok(res, result, 'Result retrieved')
})

export default {
  list,
  analysis,
  evaluate,
  publish,
  hold,
  exportCsv,
  exportResultsPdf,
  mine,
  getMine,
}
