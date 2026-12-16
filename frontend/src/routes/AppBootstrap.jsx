import { useEffect } from 'react'
import { useDispatch } from 'react-redux'
import { fetchCurrentUser } from '../store/slices/authSlice'
import { setServerOffset } from '../utils/serverTime'
import { API_BASE_URL, SOCKETS_ENABLED } from '../config/env'
import { getSocket, connectSocket } from '../services/socket'

/**
 * Runs once at app start:
 *  1. asks the backend for the authoritative server time (timer safety),
 *  2. restores the session via GET /auth/me,
 *  3. opens the Socket.IO connection only when a session actually exists.
 *
 * Until step 2 resolves, `auth.initialized` stays false and the route guards
 * render a full-page loader instead of flashing the login screen.
 */
export function AppBootstrap({ children }) {
  const dispatch = useDispatch()

  useEffect(() => {
    let cancelled = false

    async function bootstrap() {
      // Server clock first — the countdown must not start on a wrong base.
      try {
        const res = await fetch(`${API_BASE_URL}/time`, { credentials: 'include' })
        if (res.ok) {
          const body = await res.json()
          const serverNow = body?.data?.serverTime ?? body?.serverTime
          if (!cancelled && serverNow) setServerOffset(new Date(serverNow).getTime())
        }
      } catch {
        // Backend may not exist yet during Phase 1 — local clock is the fallback.
      }

      const action = await dispatch(fetchCurrentUser())
      // Must test the action type: `rejectWithValue` also sets `payload`.
      if (!cancelled && SOCKETS_ENABLED && fetchCurrentUser.fulfilled.match(action)) {
        connectSocket({ userId: action.payload.id, role: action.payload.role })
      }
    }

    bootstrap()
    return () => {
      cancelled = true
      getSocket()?.disconnect()
    }
  }, [dispatch])

  return children
}

export default AppBootstrap
