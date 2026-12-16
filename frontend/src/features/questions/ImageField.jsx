import { useRef, useState } from 'react'

import { uploadsApi } from '../../services/api/uploads.api'
import { describeApiError } from '../../services/apiError'
import { Button } from '../../components/ui'
import { validateImageFile } from './questionSchemas'

/**
 * Controlled image slot used for both the question and each option.
 *
 * The file goes straight from the input to the upload endpoint; only the
 * resulting media descriptor reaches form state, so a failed upload leaves no
 * half-attached reference behind.
 */
export function ImageField({ label = 'Image (optional)', value, onChange, error }) {
  const inputRef = useRef(null)
  const [busy, setBusy] = useState(false)
  const [localError, setLocalError] = useState(null)

  async function handleFile(event) {
    const file = event.target.files?.[0]
    // Clearing lets the same file be re-picked after a failed attempt.
    event.target.value = ''
    if (!file) return

    const problem = validateImageFile(file)
    if (problem) {
      setLocalError(problem)
      return
    }

    setLocalError(null)
    setBusy(true)
    try {
      onChange(await uploadsApi.image(file))
    } catch (caught) {
      setLocalError(describeApiError(caught, 'The image could not be uploaded'))
    } finally {
      setBusy(false)
    }
  }

  const message = localError || error

  return (
    <div>
      <p className="mb-1.5 text-sm font-medium text-slate-700">{label}</p>

      {value ? (
        <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-2">
          <img
            src={value.url}
            alt=""
            className="h-16 w-16 shrink-0 rounded border border-slate-200 bg-white object-cover"
          />
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs text-slate-500">
              {value.width && value.height ? `${value.width} × ${value.height}` : value.format || 'Image'}
              {value.bytes ? ` · ${Math.round(value.bytes / 1024)} KB` : ''}
            </p>
            <div className="mt-1.5 flex gap-1.5">
              <Button variant="secondary" size="sm" disabled={busy} onClick={() => inputRef.current?.click()}>
                {busy ? 'Uploading…' : 'Replace'}
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  onChange(null)
                  setLocalError(null)
                }}
              >
                Remove
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="flex h-20 w-full items-center justify-center rounded-lg border border-dashed border-slate-300 bg-slate-50 text-sm text-slate-500 transition-colors hover:border-indigo-400 hover:text-indigo-600 disabled:opacity-60"
        >
          {busy ? 'Uploading…' : 'Upload image'}
        </button>
      )}

      <input
        ref={inputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        // Removed from the tab order and the a11y tree: the visible button
        // drives this input, so exposing a second unlabelled control would
        // just give keyboard users a dead end.
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={handleFile}
      />

      {message && (
        <p role="alert" className="mt-1.5 text-xs text-rose-600">
          {message}
        </p>
      )}
    </div>
  )
}

export default ImageField
