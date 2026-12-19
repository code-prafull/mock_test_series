import { ok, created } from '../../shared/response.js'
import { asyncHandler } from '../../utils/asyncHandler.js'
import { validated } from '../../middleware/validate.js'
import * as service from './attempt.service.js'

/** GET /attempts/available — the student's own exam dashboard (PRD 8.2). */
export const myExams = asyncHandler(async (req, res) => {
  const payload = await service.listMyExams(req.auth)
  return ok(res, payload, 'Examinations retrieved')
})

/** POST /exams/:examId/attempts — start or resume. */
export const start = asyncHandler(async (req, res) => {
  const payload = await service.startAttempt(req.auth, req.params.examId, req)
  if (payload.resumed) return ok(res, payload, 'Examination resumed')
  return created(res, payload, 'Examination started')
})

/** GET /attempts/:attemptId — full resume state (PRD 8.10 recovery). */
export const get = asyncHandler(async (req, res) => {
  const payload = await service.getAttempt(req.auth, req.params.attemptId, req)
  return ok(res, payload, 'Attempt retrieved')
})

/** GET /attempts/:attemptId/questions — delivered paper, answer key withheld. */
export const questions = asyncHandler(async (req, res) => {
  const items = await service.getQuestions(req.auth, req.params.attemptId)
  return ok(res, items, 'Questions retrieved')
})

/** GET /attempts/:attemptId/answers — durably saved answers only. */
export const answers = asyncHandler(async (req, res) => {
  const items = await service.getAnswers(req.auth, req.params.attemptId)
  return ok(res, items, 'Answers retrieved')
})

/** PUT /attempts/:attemptId/answers/:questionId — idempotent save. */
export const saveAnswer = asyncHandler(async (req, res) => {
  const ack = await service.saveAnswer(
    req.auth,
    req.params.attemptId,
    req.params.questionId,
    validated(req, 'body'),
    req,
  )
  return ok(res, ack, ack.unchanged ? 'Answer already saved' : 'Answer saved')
})

/** POST /attempts/:attemptId/submit — atomic, idempotent finalisation. */
export const submit = asyncHandler(async (req, res) => {
  const result = await service.submitAttempt(req.auth, req.params.attemptId, req)
  return ok(res, result, result.alreadyFinalised ? 'Attempt already submitted' : 'Examination submitted')
})

/** POST /attempts/:attemptId/violations — proctoring report (PRD 8.11). */
export const reportViolation = asyncHandler(async (req, res) => {
  const result = await service.reportViolation(
    req.auth,
    req.params.attemptId,
    validated(req, 'body').type,
    req,
  )
  return ok(res, result, 'Violation recorded')
})

export default { myExams, start, get, questions, answers, saveAnswer, reportViolation, submit }
