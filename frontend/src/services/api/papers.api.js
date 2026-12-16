import { http } from '../http'

/** PRD 8.8 — examination paper built from the question bank. */
export const papersApi = {
  list: (examId) => http.get(`/exams/${examId}/questions`),

  /** Idempotent: questions already on the paper are skipped server-side. */
  attach: (examId, questionIds) => http.post(`/exams/${examId}/questions`, { questionIds }),

  /** Per-paper marks override. */
  updateRow: (examId, questionId, body) =>
    http.patch(`/exams/${examId}/questions/${questionId}`, body),

  detach: (examId, questionId) => http.delete(`/exams/${examId}/questions/${questionId}`),

  /** Sends the complete desired order — the server validates the whole set. */
  reorder: (examId, questionIds) => http.put(`/exams/${examId}/questions/order`, { questionIds }),
}

export default papersApi
