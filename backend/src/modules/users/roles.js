/** Role constants shared by backend and validators (PRD section 4). */
export const ROLES = Object.freeze({
  HOD: 'HOD',
  FACULTY: 'FACULTY',
  STUDENT: 'STUDENT',
})

export const ALL_ROLES = Object.values(ROLES)

/** Roles that may sign in with institutional credentials. */
export const STAFF_ROLES = [ROLES.HOD, ROLES.FACULTY]
