import { http } from '../http'

/** PRD 11 — Authentication endpoints. */
export const authApi = {
  login: (credentials) => http.post('/auth/login', credentials),
  register: (payload) => http.post('/auth/register', payload),
  logout: () => http.post('/auth/logout'),
  refresh: () => http.post('/auth/refresh'),
  me: () => http.get('/auth/me'),
  forgotPassword: (body) => http.post('/auth/forgot-password', body),
  resetPassword: (body) => http.post('/auth/reset-password', body),
}
