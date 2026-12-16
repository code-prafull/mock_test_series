import { ROLES } from '../constants'

/** Redirect target after a successful login, per role (PRD section 15). */
export function homePathFor(role) {
  switch (role) {
    case ROLES.HOD:
      return '/hod'
    case ROLES.FACULTY:
      return '/faculty'
    case ROLES.STUDENT:
      return '/student'
    default:
      return '/login'
  }
}
