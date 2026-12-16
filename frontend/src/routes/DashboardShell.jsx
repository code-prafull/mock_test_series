import { Navigate, Outlet } from 'react-router-dom'
import { useSelector } from 'react-redux'
import { DashboardLayout } from '../layouts/DashboardLayout'
import { homePathFor } from './paths'

/** Wraps every authenticated page in the shared sidebar/topbar chrome. */
export function DashboardShell() {
  return (
    <DashboardLayout>
      <Outlet />
    </DashboardLayout>
  )
}

/** Sends `/` to the correct dashboard for the signed-in role. */
export function RoleHomeRedirect() {
  const user = useSelector((state) => state.auth.user)
  return <Navigate to={user ? homePathFor(user.role) : '/login'} replace />
}

export default DashboardShell
