import { useEffect } from 'react'
import { useDispatch, useSelector } from 'react-redux'
import { dismissToast } from '../../store/slices/uiSlice'
import { cx } from '../../utils/cx'

const toneClasses = {
  info: 'border-slate-200 bg-white text-slate-800',
  success: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  error: 'border-rose-200 bg-rose-50 text-rose-800',
  warning: 'border-amber-200 bg-amber-50 text-amber-800',
}

function ToastItem({ toast }) {
  const dispatch = useDispatch()

  useEffect(() => {
    if (!toast.timeoutMs) return undefined
    const id = setTimeout(() => dispatch(dismissToast(toast.id)), toast.timeoutMs)
    return () => clearTimeout(id)
  }, [toast.id, toast.timeoutMs, dispatch])

  return (
    <div
      role={toast.type === 'error' ? 'alert' : 'status'}
      className={cx(
        'pointer-events-auto w-full max-w-sm rounded-lg border px-4 py-3 text-sm shadow-lg',
        toneClasses[toast.type] || toneClasses.info,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <span>{toast.message}</span>
        <button
          type="button"
          aria-label="Dismiss notification"
          onClick={() => dispatch(dismissToast(toast.id))}
          className="text-current opacity-50 transition-opacity hover:opacity-100"
        >
          ✕
        </button>
      </div>
    </div>
  )
}

/** Fixed toast stack driven by the `ui` slice. */
export function ToastContainer() {
  const toasts = useSelector((state) => state.ui.toasts)

  if (toasts.length === 0) return null

  return (
    <div className="pointer-events-none fixed inset-x-0 top-4 z-50 flex flex-col items-center gap-2 px-4">
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} />
      ))}
    </div>
  )
}

export default ToastContainer
