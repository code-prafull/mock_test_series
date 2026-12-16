import { http } from '../http'

/** PRD 11 — Faculty management endpoints (HOD only). */
export const facultyApi = {
  list: (params) => http.get('/faculty', params),
  get: (id) => http.get(`/faculty/${id}`),
  create: (body) => http.post('/faculty', body),
  update: (id, body) => http.patch(`/faculty/${id}`, body),
  remove: (id) => http.delete(`/faculty/${id}`),
}
