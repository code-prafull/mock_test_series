import { useSelector } from 'react-redux'
import { ROLES } from '../constants'

/** Convenience selectors for the current session. */
export function useAuth() {
  const user = useSelector((state) => state.auth.user)
  const status = useSelector((state) => state.auth.status)
  const initialized = useSelector((state) => state.auth.initialized)
  const error = useSelector((state) => state.auth.error)

  return {
    user,
    status,
    initialized,
    error,
    isAuthenticated: status === 'authenticated',
    isLoading: status === 'loading',
    role: user?.role ?? null,
    isHod: user?.role === ROLES.HOD,
    isFaculty: user?.role === ROLES.FACULTY,
    isStudent: user?.role === ROLES.STUDENT,
  }
}
