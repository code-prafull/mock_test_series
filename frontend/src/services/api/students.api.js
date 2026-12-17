import { http, cleanParams } from '../http'

/** PRD 11 — Student management endpoints (HOD only). */
export const studentsApi = {
  /** Unwrapped array — handy when the whole set is fetched at once. */
  list: (params) => http.get('/students', cleanParams(params)),

  /** `{ items, pagination }` — for screens that actually page. */
  listPaged: (params) => http.list('/students', cleanParams(params)),

  get: (id) => http.get(`/students/${id}`),
  create: (body) => http.post('/students', body),
  update: (id, body) => http.patch(`/students/${id}`, body),
  remove: (id) => http.delete(`/students/${id}`),
  resetPassword: (id, password) => http.post(`/students/${id}/reset-password`, { password }),

  /**
   * The signed-in faculty member's own class list. Scoped to their
   * department server-side — the department is never taken from the client.
   */
  mine: (params) => http.list('/students/mine', cleanParams(params)),

  // v2 — bulk import/export. The backend routes (`POST /students/import`,
  // `GET /students/export`) are not built yet, so these would 404. Left
  // here as the intended shape rather than wired into a button that fails.
  // import: (formData) =>
  //   http.post('/students/import', formData, {
  //     headers: { 'Content-Type': 'multipart/form-data' },
  //   }),
  // export: (params) => http.get('/students/export', params),
}

export default studentsApi
