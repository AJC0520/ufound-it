import { useEffect, useRef, useState } from 'react'
import { searchPlaces, type PlaceResult } from '../utils/place-search'

// Long enough for a slow connection, short enough that the user isn't
// left waiting without being told it failed.
const SEARCH_TIMEOUT_MS = 8000

export type SearchStatus = 'idle' | 'loading' | 'done' | 'failed'

/**
 * Searches for places by name when `search` is called, and keeps the
 * results and which one is highlighted for keyboard navigation. A new
 * search cancels the one before it, so a slow answer for an old query
 * can't replace the results.
 */
export function usePlaceSearch() {
  const [status, setStatus] = useState<SearchStatus>('idle')
  const [results, setResults] = useState<PlaceResult[]>([])
  // -1 means none, so Enter searches again until an arrow key picks one.
  const [activeIndex, setActiveIndex] = useState(-1)
  const controllerRef = useRef<AbortController | null>(null)

  useEffect(() => () => controllerRef.current?.abort(), [])

  async function search(query: string) {
    if (!query.trim()) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setStatus('loading')
    setResults([])
    setActiveIndex(-1)
    const timeout = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS)

    try {
      const found = await searchPlaces(query, controller.signal)
      if (controllerRef.current !== controller) return
      setResults(found)
      setStatus('done')
    } catch {
      // A newer search aborted this one and reports its own status.
      if (controllerRef.current !== controller) return
      setStatus('failed')
    } finally {
      clearTimeout(timeout)
    }
  }

  /** Moves the highlight, wrapping around at both ends. */
  function moveActive(step: 1 | -1) {
    if (results.length === 0) return
    setActiveIndex((current) => {
      if (current === -1) return step === 1 ? 0 : results.length - 1
      return (current + step + results.length) % results.length
    })
  }

  /** Hides the results and cancels a search that is still running. */
  function close() {
    controllerRef.current?.abort()
    controllerRef.current = null
    setStatus('idle')
    setResults([])
    setActiveIndex(-1)
  }

  return { status, results, activeIndex, search, moveActive, close }
}
