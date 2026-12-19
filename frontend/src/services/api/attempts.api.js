import { http } from '../http'

/**
 * PRD 11 — Attempt + answer endpoints.
 * These are the hot path of the exam engine: every answer change goes
 * through `saveAnswer`, which must be idempotent (upsert on the backend).
 */
export const attemptsApi = {
  /** The student's own dashboard — upcoming / active / completed (PRD 8.2). */
  available: () => http.get('/attempts/available'),

  /**
   * Start or resume. Returns `{ resumed, attempt, exam, questions, answers,
   * serverEpoch }` — the whole session, so a page reload rehydrates in one
   * round trip (PRD 8.10 network recovery).
   */
  start: (examId) => http.post(`/exams/${examId}/attempts`),

  get: (attemptId) => http.get(`/attempts/${attemptId}`),
  questions: (attemptId) => http.get(`/attempts/${attemptId}/questions`),
  submit: (attemptId, body) => http.post(`/attempts/${attemptId}/submit`, body ?? {}),

  answers: (attemptId) => http.get(`/attempts/${attemptId}/answers`),

  /** Idempotent: a retried payload overwrites rather than duplicates. */
  saveAnswer: (attemptId, questionId, body) =>
    http.put(`/attempts/${attemptId}/answers/${questionId}`, body),

  /**
   * Proctoring report (PRD 8.11) — the browser says it left the paper.
   * The server owns the count; this only says what happened, and a failure
   * here must never interrupt the examination itself.
   */
  reportViolation: (attemptId, body) => http.post(`/attempts/${attemptId}/violations`, body ?? {}),
}

export default attemptsApi
