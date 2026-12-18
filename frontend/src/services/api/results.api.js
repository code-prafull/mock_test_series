import { http } from '../http'

/**
 * PRD 11 — Results (8.12 evaluation, 8.13 publication, 8.14 export).
 *
 * Split deliberately into two halves: `listForExam` / `analysis` / `publish`
 * are staff-only reporting, while `mine` / `get` are the student's own
 * published results. The backend enforces the split — a student token simply
 * cannot reach the staff routes.
 */
export const resultsApi = {
  /* ---------------- Staff (HOD + assigned faculty) ---------------- */

  /** Returns `{ items, total, page, limit, stats, exam }`. */
  listForExam: (examId, params) => http.get(`/exams/${examId}/results`, params),
  analysis: (examId) => http.get(`/exams/${examId}/results/analysis`),

  /** Marks every finished attempt; `recalculate: true` re-grades all of them. */
  evaluate: (examId, body) => http.post(`/exams/${examId}/results/evaluate`, body ?? {}),
  publish: (examId) => http.post(`/exams/${examId}/results/publish`, {}),
  hold: (examId) => http.post(`/exams/${examId}/results/hold`, {}),

  /** CSV document, fetched as a blob so the browser can save it (PRD 8.14). */
  exportCsv: (examId) =>
    http.get(`/exams/${examId}/results/export`, undefined, { responseType: 'blob' }),

  /**
   * The same sheet as a single PDF: cohort summary plus every student's
   * marks and PASS/FAIL, for printing or circulating after the paper.
   */
  exportPdf: (examId) =>
    http.get(`/exams/${examId}/results/export/pdf`, undefined, { responseType: 'blob' }),

  /* ---------------- Student (own results only) ---------------- */

  /** Returns `{ items, total, page, limit }` — published results only. */
  mine: (params) => http.get('/results/mine', params),
  get: (resultId) => http.get(`/results/${resultId}`),
}

export default resultsApi
