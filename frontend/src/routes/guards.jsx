import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useSelector } from 'react-redux'
import { FullPageLoader } from '../components/ui'
import { homePathFor } from './paths'

/**
 * Gate for every authenticated route.
 * - `loading`   → session still being restored, show a loader (not a redirect)
 * - `anonymous` → send to /login, remembering where they were headed
 * - `role`      → optional list of roles allowed to enter
 */
export function RequireAuth({ roles }) {
  const status = useSelector((state) => state.auth.status)
  const initialized = useSelector((state) => state.auth.initialized)
  const user = useSelector((state) => state.auth.user)
  const location = useLocation()

  if (!initialized || status === 'loading') return <FullPageLoader />

  // `role` is what every redirect below keys off: a payload without one (a
  // misrouted response that slipped through as a 200) must not count as a
  // session, or the router bounces between the same two routes forever.
  if (status !== 'authenticated' || !user?.role) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  }

  if (roles && roles.length > 0 && !roles.includes(user.role)) {
    // Signed in but on someone else's turf — bounce to their own home.
    return <Navigate to={homePathFor(user.role)} replace />
  }

  return <Outlet />
}

/** Keeps already-signed-in users away from /login and /register-style pages. */
export function RedirectIfAuthenticated() {
  const status = useSelector((state) => state.auth.status)
  const initialized = useSelector((state) => state.auth.initialized)
  const user = useSelector((state) => state.auth.user)

  if (!initialized || status === 'loading') return <FullPageLoader />

  if (status === 'authenticated' && user?.role) {
    return <Navigate to={homePathFor(user.role)} replace />
  }

  return <Outlet />
}
