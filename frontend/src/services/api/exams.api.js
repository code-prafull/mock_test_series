import { http } from '../http'

/** PRD 11 — Examination lifecycle endpoints. */
export const examsApi = {
  list: (params) => http.list('/exams', params),
  get: (id) => http.get(`/exams/${id}`),
  create: (body) => http.post('/exams', body),
  update: (id, body) => http.patch(`/exams/${id}`, body),

  publish: (id) => http.post(`/exams/${id}/publish`),
  start: (id) => http.post(`/exams/${id}/start`),
  pause: (id) => http.post(`/exams/${id}/pause`),
  resume: (id) => http.post(`/exams/${id}/resume`),
  complete: (id) => http.post(`/exams/${id}/complete`),
  terminate: (id, reason) => http.post(`/exams/${id}/terminate`, { reason }),
  cancel: (id) => http.post(`/exams/${id}/cancel`),

  monitoring: (id, params) => http.get(`/exams/${id}/monitoring`, params),
  monitoringSummary: (id) => http.get(`/exams/${id}/monitoring/summary`),
}
