import { http } from '../http'

/** PRD 11 — Student management endpoints (HOD only). */
export const studentsApi = {
  list: (params) => http.get('/students', params),
  get: (id) => http.get(`/students/${id}`),
  create: (body) => http.post('/students', body),
  update: (id, body) => http.patch(`/students/${id}`, body),
  remove: (id) => http.delete(`/students/${id}`),
  import: (formData) =>
    http.post('/students/import', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  export: (params) => http.get('/students/export', params),
}
