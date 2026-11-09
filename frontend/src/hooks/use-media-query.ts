import { useSyncExternalStore } from 'react'

/**
 * Whether a CSS media query matches right now, kept up to date as the window
 * changes. For things CSS can't do on its own, such as not requesting data
 * that a small screen doesn't show. Without matchMedia (jsdom) it is false.
 */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia?.(query)
      list?.addEventListener('change', onChange)
      return () => list?.removeEventListener('change', onChange)
    },
    () => window.matchMedia?.(query).matches ?? false,
    () => false,
  )
}
