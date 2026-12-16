import { http } from '../http'

/** Department structure: semesters and sections are configured, not hard-coded (PRD 8.5). */
export const departmentsApi = {
  list: (params) => http.get('/departments', params),
  get: (id) => http.get(`/departments/${id}`),
  create: (body) => http.post('/departments', body),
  update: (id, body) => http.patch(`/departments/${id}`, body),
  remove: (id) => http.delete(`/departments/${id}`),
}

export default departmentsApi
