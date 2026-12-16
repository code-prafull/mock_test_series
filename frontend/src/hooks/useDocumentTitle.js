import { useEffect } from 'react'

/** Sets `document.title` while the component is mounted. */
export function useDocumentTitle(title) {
  useEffect(() => {
    const previous = document.title
    document.title = title ? `${title} · CSE Exam Platform` : 'CSE Exam Platform'
    return () => {
      document.title = previous
    }
  }, [title])
}
