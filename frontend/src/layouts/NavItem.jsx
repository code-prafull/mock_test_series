import { NavLink } from 'react-router-dom'
import { cx } from '../utils/cx'

/** Single sidebar link. The `:role` placeholder is replaced with the live role. */
export function NavItem({ item, role, onNavigate }) {
  const to = item.path.replace(':role', role)

  return (
    <NavLink
      to={to}
      end={item.end}
      onClick={onNavigate}
      className={({ isActive }) =>
        cx(
          'flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
          isActive
            ? 'bg-indigo-50 text-indigo-700'
            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
        )
      }
    >
      <span aria-hidden="true" className="w-5 text-center">
        {item.icon}
      </span>
      {item.label}
    </NavLink>
  )
}

export default NavItem
