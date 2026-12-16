import { ROLES } from '../../constants'

/**
 * Lifecycle buttons per examination status (PRD 8.6) and who may press them.
 *
 * The backend re-checks every one of these — this list only decides what to
 * render, it is never the security boundary.
 */
export const ACTIONS = {
  publish: { label: 'Publish', hint: 'Open registration for assigned students', tone: 'primary' },
  start: { label: 'Start now', hint: 'Go live immediately', tone: 'primary' },
  pause: { label: 'Pause', hint: 'Freeze the timer for everyone', tone: 'secondary' },
  resume: { label: 'Resume', hint: 'Unfreeze the examination', tone: 'primary' },
  complete: { label: 'Mark completed', hint: 'Close submissions early', tone: 'secondary' },
  cancel: { label: 'Cancel', hint: 'HOD only — abandons the examination', tone: 'danger', hodOnly: true },
  terminate: { label: 'Terminate', hint: 'HOD only — force-stops a running exam', tone: 'danger', hodOnly: true },
}

const BY_STATUS = {
  DRAFT: ['publish', 'cancel'],
  SCHEDULED: ['start', 'complete', 'cancel'],
  LIVE: ['pause', 'complete', 'terminate'],
  PAUSED: ['resume', 'complete', 'terminate'],
  COMPLETED: [],
  CANCELLED: [],
  RESULTS_PUBLISHED: [],
}

/** Verbs available for a given status, filtered by the caller's role. */
export function availableActions(status, role) {
  const isHod = role === ROLES.HOD
  return (BY_STATUS[status] ?? []).filter((verb) => isHod || !ACTIONS[verb].hodOnly)
}

/** Editing is locked once the paper is published (PRD 8.6). */
export function isEditable(status) {
  return status === 'DRAFT'
}

export const EXAM_STATUS_LABELS = {
  DRAFT: 'Draft',
  SCHEDULED: 'Scheduled',
  LIVE: 'Live',
  PAUSED: 'Paused',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  RESULTS_PUBLISHED: 'Results published',
}
