import { useEffect, useRef, useState } from 'react'
import { formatRemaining, nowServerTime } from '../utils/serverTime'

/**
 * Countdown timer driven by the SERVER clock offset (PRD 8.10).
 *
 * The browser timer is display only: we always compare the deadline against
 * `nowServerTime()` (local clock + measured server offset), so changing the
 * device clock cannot extend an examination.
 *
 * @param {number|null} expiresAtEpochMs absolute deadline from the backend
 * @param {{onExpire?: () => void, tickMs?: number}} options
 */
export function useCountdown(expiresAtEpochMs, { onExpire, tickMs = 1000 } = {}) {
  const [now, setNow] = useState(() => nowServerTime())
  const expiredRef = useRef(false)
  const onExpireRef = useRef(onExpire)

  // Keep the latest callback without re-creating the interval.
  useEffect(() => {
    onExpireRef.current = onExpire
  }, [onExpire])

  // Synchronise with the (offset-corrected) clock. The initial value comes
  // from `useState`; subsequent ticks pick up any server-offset correction
  // measured later by AppBootstrap.
  useEffect(() => {
    const id = setInterval(() => setNow(nowServerTime()), tickMs)
    return () => clearInterval(id)
  }, [tickMs])

  const remainingMs = expiresAtEpochMs ? Math.max(0, expiresAtEpochMs - now) : 0

  // Fire exactly once when the deadline passes.
  useEffect(() => {
    if (!expiresAtEpochMs) return
    if (remainingMs > 0) {
      expiredRef.current = false
      return
    }
    if (!expiredRef.current) {
      expiredRef.current = true
      onExpireRef.current?.()
    }
  }, [expiresAtEpochMs, remainingMs])

  const totalSeconds = Math.floor(remainingMs / 1000)

  return {
    remainingMs,
    display: formatRemaining(remainingMs),
    isExpired: Boolean(expiresAtEpochMs) && remainingMs <= 0,
    isLow: totalSeconds > 0 && totalSeconds <= 60,
    totalSeconds,
    now,
  }
}
