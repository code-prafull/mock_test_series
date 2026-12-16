import { cx } from '../../utils/cx'

export function Spinner({ size = 'md', className = '' }) {
  const sizes = { sm: 'h-4 w-4', md: 'h-6 w-6', lg: 'h-10 w-10' }
  return (
    <span
      role="status"
      aria-label="Loading"
      className={cx(
        'animate-spin rounded-full border-2 border-slate-300 border-t-indigo-600',
        sizes[size],
        className,
      )}
    />
  )
}

/** Full-area loading state for routes and data panels. */
export function LoadingState({ label = 'Loading…' }) {
  return (
    <div className="flex min-h-[240px] flex-col items-center justify-center gap-3 text-slate-500">
      <Spinner />
      <p className="text-sm">{label}</p>
    </div>
  )
}

/** Route-level fallback shown while the session is being restored. */
export function FullPageLoader({ label = 'Preparing your session…' }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50">
      <div className="flex flex-col items-center gap-3 text-slate-500">
        <Spinner size="lg" />
        <p className="text-sm">{label}</p>
      </div>
    </div>
  )
}

export default Spinner
