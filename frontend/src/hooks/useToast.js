import { useCallback } from 'react'
import { useDispatch } from 'react-redux'
import { dismissToast, pushToast } from '../store/slices/uiSlice'

/** Toast helper: `const toast = useToast(); toast.success('Saved')`. */
export function useToast() {
  const dispatch = useDispatch()

  const show = useCallback(
    (message, type = 'info', timeoutMs) => dispatch(pushToast({ message, type, timeoutMs })),
    [dispatch],
  )

  return {
    show,
    info: (m) => show(m, 'info'),
    success: (m) => show(m, 'success'),
    error: (m) => show(m, 'error'),
    warning: (m) => show(m, 'warning'),
    dismiss: (id) => dispatch(dismissToast(id)),
  }
}
