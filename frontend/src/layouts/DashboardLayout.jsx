import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useDispatch } from 'react-redux'
import { logout } from '../store/slices/authSlice'
import { useAuth } from '../hooks/useAuth'
import { homePathFor } from '../routes/paths'
import { NavItem } from './NavItem'
import { navForRole, COMMON_NAV } from './navConfig'
import { Button } from '../components/ui'
import { NotificationBell } from '../features/notifications/NotificationBell'
import { cx } from '../utils/cx'

const ROLE_LABEL = { HOD: 'Head of Department', FACULTY: 'Faculty', STUDENT: 'Student' }

/**
 * Chrome shared by all three dashboards: fixed sidebar + topbar.
 * Sidebar collapses on tablet widths; the toggle lives in the topbar.
 */
export function DashboardLayout({ children }) {
  const { user, role } = useAuth()
  const dispatch = useDispatch()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)

  const items = navForRole(role)

  async function handleLogout() {
    await dispatch(logout())
    navigate('/login', { replace: true })
  }

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Mobile backdrop */}
      {open && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/40 lg:hidden"
          onClick={() => setOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar */}
      <aside
        className={cx(
          'fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white',
          'transition-transform lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-16 items-center gap-2 border-b border-slate-100 px-5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
            CSE
          </span>
          <span className="text-sm font-semibold text-slate-900">Exam Platform</span>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {items.map((item) => (
            <NavItem key={item.path} item={item} role={role} onNavigate={() => setOpen(false)} />
          ))}

          <div className="my-3 border-t border-slate-100" />

          {COMMON_NAV.map((item) => (
            <NavItem key={item.path} item={item} role={role} onNavigate={() => setOpen(false)} />
          ))}
        </nav>

        <div className="border-t border-slate-100 p-4">
          <div className="mb-3">
            <p className="truncate text-sm font-medium text-slate-900">{user?.name}</p>
            <p className="truncate text-xs text-slate-500">
              {ROLE_LABEL[role] || role}
              {user?.email ? ` · ${user.email}` : ''}
            </p>
          </div>
          <Button variant="secondary" size="sm" className="w-full" onClick={handleLogout}>
            Sign out
          </Button>
        </div>
      </aside>

      {/* Main column */}
      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-6">
          <button
            type="button"
            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            onClick={() => setOpen((v) => !v)}
            aria-label="Toggle navigation"
          >
            ☰
          </button>

          <Link
            to={homePathFor(role)}
            className="text-sm font-semibold text-slate-900 hover:text-indigo-600"
          >
            {ROLE_LABEL[role] || role} Dashboard
          </Link>

          <div className="flex items-center gap-3">
            {/* PRD 9.7 — unread badge plus the five most recent, right where
                the profile menu already is. */}
            <NotificationBell />
            <span className="hidden text-sm text-slate-500 sm:inline">{user?.name}</span>
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-indigo-100 text-sm font-semibold text-indigo-700">
              {user?.name?.charAt(0)?.toUpperCase() || '?'}
            </span>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6">{children}</main>
      </div>
    </div>
  )
}

export default DashboardLayout
