/** Shared application constants (frontend mirror of the PRD contract). */

export const ROLES = Object.freeze({
  HOD: 'HOD',
  FACULTY: 'FACULTY',
  STUDENT: 'STUDENT',
})

export const EXAM_STATUS = Object.freeze({
  DRAFT: 'DRAFT',
  SCHEDULED: 'SCHEDULED',
  LIVE: 'LIVE',
  PAUSED: 'PAUSED',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
  RESULTS_PUBLISHED: 'RESULTS_PUBLISHED',
})

export const ATTEMPT_STATUS = Object.freeze({
  IN_PROGRESS: 'IN_PROGRESS',
  SUBMITTED: 'SUBMITTED',
  EXPIRED: 'EXPIRED',
  EVALUATION_PENDING: 'EVALUATION_PENDING',
  EVALUATED: 'EVALUATED',
})

/** Question navigation palette statuses (PRD 8.9). */
export const QUESTION_STATUS = Object.freeze({
  NOT_VISITED: 'NOT_VISITED',
  NOT_ANSWERED: 'NOT_ANSWERED',
  ANSWERED: 'ANSWERED',
  MARKED: 'MARKED',
  ANSWERED_MARKED: 'ANSWERED_MARKED',
})

/** Accepted image formats for question/option media (PRD 8.7). */
export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
export const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024 // 5 MB

/** Local storage keys. Access tokens should NOT be stored here in production
 *  (HTTP-only cookies are preferred) — kept for fallback/dev use only. */
export const STORAGE_KEYS = Object.freeze({
  ACCESS_TOKEN: 'cse_exam_access_token',
  REFRESH_TOKEN: 'cse_exam_refresh_token',
  PENDING_ANSWERS: 'cse_exam_pending_answers',
})
