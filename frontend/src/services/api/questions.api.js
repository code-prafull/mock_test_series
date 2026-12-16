import { http } from '../http'

/** PRD 8.7 / 11 — reusable question bank. */
export const questionsApi = {
  /** Paginated, so this uses `http.list` rather than the unwrapping `http.get`. */
  list: (params) => http.list('/questions', params),

  /** Distinct subjects and topics, used to populate the filter controls. */
  filters: () => http.get('/questions/filters'),

  get: (id) => http.get(`/questions/${id}`),
  create: (body) => http.post('/questions', body),
  update: (id, body) => http.patch(`/questions/${id}`, body),
  remove: (id) => http.delete(`/questions/${id}`),

  /**
   * Bulk JSON import. Returns `{ created, failed: [{ index, message }] }` —
   * rows are validated individually, so one bad row never discards the batch.
   */
  import: (questions) => http.post('/questions/import', { questions }),
}

export default questionsApi
