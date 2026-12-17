/**
 * Presentation for each notification type (PRD 8.15).
 *
 * Kept apart from the words the server sends: the API owns *what* is said,
 * this file only decides how it looks in the bell and the inbox, so a copy
 * change never has to touch the components.
 */

const META = {
  EXAM_ANNOUNCED: { icon: '📢', tone: 'indigo', label: 'Announced' },
  EXAM_REMINDER: { icon: '⏰', tone: 'amber', label: 'Reminder' },
  EXAM_STARTED: { icon: '▶️', tone: 'sky', label: 'Started' },
  EXAM_COMPLETED: { icon: '🏁', tone: 'slate', label: 'Completed' },
  RESULTS_PUBLISHED: { icon: '🏅', tone: 'emerald', label: 'Results' },
}

const FALLBACK = { icon: '🔔', tone: 'slate', label: 'Update' }

/** `{ icon, tone, label }` for a type the backend may not have told us about. */
export function metaFor(type) {
  return META[type] ?? FALLBACK
}

export default META
