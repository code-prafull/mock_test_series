import { EmptyState } from '../components/ui'
import { useDocumentTitle } from '../hooks/useDocumentTitle'

/**
 * Temporary shell for routes that belong to a later phase.
 * Keeps navigation honest (no 404s) while Phase 1 is in progress.
 */
export function PlaceholderPage({ title, description, phase }) {
  useDocumentTitle(title)
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      </div>
      <EmptyState
        icon="🚧"
        title="Under construction"
        description={
          phase
            ? `This screen is scheduled for ${phase}. The foundation (routing, layout, API layer) is already in place.`
            : 'This screen will be implemented in a later phase.'
        }
      />
    </div>
  )
}

export default PlaceholderPage
