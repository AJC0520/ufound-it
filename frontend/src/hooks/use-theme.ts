import { useEffect, useState } from 'react'

export type Theme = 'light' | 'dark'

// The inline script in index.html reads the same key, to apply a saved
// choice before the page is first drawn.
const STORAGE_KEY = 'theme'
const DARK_QUERY = '(prefers-color-scheme: dark)'

function savedTheme(): Theme | null {
  // Reading storage throws where it is blocked, e.g. in some private
  // windows. The page then just follows the system setting.
  try {
    const value = localStorage.getItem(STORAGE_KEY)
    return value === 'light' || value === 'dark' ? value : null
  } catch {
    return null
  }
}

function systemTheme(): Theme {
  return window.matchMedia?.(DARK_QUERY).matches ? 'dark' : 'light'
}

/**
 * The theme in use, and a toggle that switches it and remembers the
 * choice. Until the user picks one, it follows the system setting, also
 * when that changes while the page is open (e.g. dark mode at sunset).
 */
export function useTheme() {
  const [chosen, setChosen] = useState(savedTheme)
  const [system, setSystem] = useState(systemTheme)

  useEffect(() => {
    if (!window.matchMedia) return
    const query = window.matchMedia(DARK_QUERY)
    const onChange = () => setSystem(query.matches ? 'dark' : 'light')
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  const theme = chosen ?? system

  function toggleTheme() {
    const next: Theme = theme === 'dark' ? 'light' : 'dark'
    // index.css switches the colors on this attribute.
    document.documentElement.dataset.theme = next
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // Not remembered after a reload, but it still applies now.
    }
    setChosen(next)
  }

  return { theme, toggleTheme }
}
