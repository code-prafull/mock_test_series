import { Card } from './Card'
import { cx } from '../../utils/cx'

/** Dashboard metric tile (HOD / Faculty / Student overview numbers). */
export function StatCard({ label, value, hint, tone = 'indigo', className = '' }) {
  const accent = {
    indigo: 'text-indigo-600',
    emerald: 'text-emerald-600',
    amber: 'text-amber-600',
    rose: 'text-rose-600',
    sky: 'text-sky-600',
    slate: 'text-slate-600',
  }

  return (
    <Card className={cx('p-5', className)}>
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className={cx('mt-2 text-3xl font-semibold tabular-nums', accent[tone])}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </Card>
  )
}

export default StatCard
