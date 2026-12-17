import { http, cleanParams } from '../http'

/** PRD 11 — Faculty management endpoints (HOD only). */
export const facultyApi = {
  /**
   * Unwrapped array. ExamForm loads the whole staff list to populate its
   * assignee checkboxes, so this deliberately returns the rows directly.
   */
  list: (params) => http.get('/faculty', cleanParams(params)),

  /** `{ items, pagination }` — for the management screen that pages. */
  listPaged: (params) => http.list('/faculty', cleanParams(params)),

  get: (id) => http.get(`/faculty/${id}`),
  create: (body) => http.post('/faculty', body),
  update: (id, body) => http.patch(`/faculty/${id}`, body),
  remove: (id) => http.delete(`/faculty/${id}`),
  resetPassword: (id, password) => http.post(`/faculty/${id}/reset-password`, { password }),
}

export default facultyApi
