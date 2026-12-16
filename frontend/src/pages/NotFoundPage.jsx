import { Link } from 'react-router-dom'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { Button } from '../components/ui'

export function NotFoundPage() {
  useDocumentTitle('Page not found')
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-50 px-6 text-center">
      <p className="text-6xl font-semibold text-indigo-600">404</p>
      <h1 className="text-lg font-semibold text-slate-900">This page does not exist</h1>
      <p className="max-w-sm text-sm text-slate-500">
        The address may be mistyped, or the page may have been moved.
      </p>
      <Link to="/">
        <Button>Back to home</Button>
      </Link>
    </div>
  )
}

export default NotFoundPage
