import { http } from '../http'

/** PRD 8.2 — department-wide counters for the overview pages. */
export const dashboardApi = {
  overview: () => http.get('/dashboard'),
}

export default dashboardApi
