/**
 * The exam countdown is presentation only (PRD 8.10). The server decides
 * whether an answer is still valid, so the browser must never trust its own
 * clock. We measure the offset between server time and local time once per
 * session and correct every displayed timestamp with it.
 */
let serverOffsetMs = 0

export function setServerOffset(serverEpochMs) {
  if (typeof serverEpochMs === 'number' && Number.isFinite(serverEpochMs)) {
    serverOffsetMs = serverEpochMs - Date.now()
  }
}

export function getServerOffsetMs() {
  return serverOffsetMs
}

/** Local clock corrected to the server's view of "now". */
export function nowServerTime() {
  return Date.now() + serverOffsetMs
}

/**
 * Milliseconds remaining until an absolute epoch deadline, never negative.
 * @param {number} expiresAtEpochMs
 */
export function remainingMs(expiresAtEpochMs) {
  return Math.max(0, expiresAtEpochMs - nowServerTime())
}

/** Format remaining time as hh:mm:ss (or mm:ss when under an hour). */
export function formatRemaining(ms) {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const pad = (n) => String(n).padStart(2, '0')
  return hours > 0
    ? `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`
}
