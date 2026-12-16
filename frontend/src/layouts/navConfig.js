import { ROLES } from '../constants'

/**
 * Navigation model for the three dashboards (PRD section 15).
 * Each entry: { label, path, roles, icon }.
 */
export const NAV_ITEMS = [
  {
    label: 'Overview',
    path: '/:role',
    icon: '▦',
    end: true,
    roles: [ROLES.HOD, ROLES.FACULTY, ROLES.STUDENT],
  },

  // HOD
  { label: 'Students', path: '/hod/students', icon: '🎓', roles: [ROLES.HOD] },
  { label: 'Faculty', path: '/hod/faculty', icon: '👥', roles: [ROLES.HOD] },
  { label: 'Departments', path: '/hod/departments', icon: '🏛', roles: [ROLES.HOD] },
  { label: 'All Examinations', path: '/hod/exams', icon: '📋', roles: [ROLES.HOD] },
  { label: 'Question Bank', path: '/hod/questions', icon: '📚', roles: [ROLES.HOD] },
  { label: 'Results', path: '/hod/results', icon: '🏅', roles: [ROLES.HOD] },
  { label: 'Live Monitor', path: '/hod/monitoring', icon: '📡', roles: [ROLES.HOD] },
  { label: 'Audit Logs', path: '/hod/audit-logs', icon: '🧾', roles: [ROLES.HOD] },

  // Faculty
  { label: 'My Examinations', path: '/faculty/exams', icon: '📋', roles: [ROLES.FACULTY] },
  { label: 'Question Bank', path: '/faculty/questions', icon: '📚', roles: [ROLES.FACULTY] },
  { label: 'Results', path: '/faculty/results', icon: '🏅', roles: [ROLES.FACULTY] },
  { label: 'Live Monitor', path: '/faculty/monitoring', icon: '📡', roles: [ROLES.FACULTY] },
  { label: 'My Students', path: '/faculty/students', icon: '🎓', roles: [ROLES.FACULTY] },

  // Student
  { label: 'Examinations', path: '/student/exams', icon: '📋', roles: [ROLES.STUDENT] },
  { label: 'Results', path: '/student/results', icon: '🏅', roles: [ROLES.STUDENT] },
  { label: 'Notifications', path: '/student/notifications', icon: '🔔', roles: [ROLES.STUDENT] },
]

/** Role-agnostic links that appear for everybody. */
export const COMMON_NAV = [{ label: 'Profile', path: '/profile', icon: '⚙' }]

export function navForRole(role) {
  return NAV_ITEMS.filter((item) => item.roles.includes(role))
}
