import { useEffect } from 'react'

/**
 * Sets the browser tab title for the current page. The page is a single
 * HTML document, so without this every route would share one title in
 * tabs, history and bookmarks, and screen readers would not hear which
 * page they are on. The previous title comes back when the page unmounts.
 */
export function useDocumentTitle(title: string) {
  useEffect(() => {
    const previousTitle = document.title
    document.title = `${title} · UFOund it`
    return () => {
      document.title = previousTitle
    }
  }, [title])
}
