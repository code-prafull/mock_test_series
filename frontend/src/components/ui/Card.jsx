import { cx } from '../../utils/cx'

/** Simple surface container used across all dashboards. */
export function Card({ className = '', children, ...props }) {
  return (
    <div
      className={cx('rounded-xl border border-slate-200 bg-white shadow-sm', className)}
      {...props}
    >
      {children}
    </div>
  )
}

export function CardHeader({ title, subtitle, actions }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
      <div>
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
      </div>
      {actions}
    </div>
  )
}

export function CardBody({ className = '', children }) {
  return <div className={cx('px-5 py-4', className)}>{children}</div>
}

export default Card
