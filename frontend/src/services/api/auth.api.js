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

  /**
   * Self-service name edit. The backend accepts `name` only — email is the
   * login identifier and every other field is an academic assignment the
   * HOD makes — so there is deliberately nothing else to send here.
   */
  updateProfile: (body) => http.patch('/auth/me', body),

  /**
   * Changes the signed-in user's password. The response carries a fresh
   * access token because the change bumps `tokenVersion` and revokes the
   * one this request authenticated with.
   */
  changePassword: async (body) => {
    const data = await http.post('/auth/change-password', body)
    return data?.accessToken ?? null
  },
}

export default authApi
