import { useApolloClient } from '@apollo/client/react'
import { useEffect, useRef, useState } from 'react'
import { PLACE_SUGGESTION_QUERY } from '../graphql/queries'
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
 *
 * When nothing is found, it asks our backend for a corrected spelling,
 * since Nominatim only finds exact names. "Trondhiem" finds nothing, but
 * gets the suggestion "Trondheim".
 */
export function usePlaceSearch() {
  const client = useApolloClient()
  const [status, setStatus] = useState<SearchStatus>('idle')
  const [results, setResults] = useState<PlaceResult[]>([])
  const [suggestion, setSuggestion] = useState<string | null>(null)
  // -1 means none, so Enter searches again until an arrow key picks one.
  const [activeIndex, setActiveIndex] = useState(-1)
  const controllerRef = useRef<AbortController | null>(null)

  useEffect(() => () => controllerRef.current?.abort(), [])

  // A failed suggestion only means none is shown, so it never fails the
  // search itself.
  async function findSuggestion(query: string, signal: AbortSignal) {
    try {
      const { data } = await client.query({
        query: PLACE_SUGGESTION_QUERY,
        variables: { search: query.trim() },
        context: { fetchOptions: { signal } },
      })
      return data?.placeSuggestion ?? null
    } catch {
      return null
    }
  }

  async function search(query: string) {
    if (!query.trim()) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setStatus('loading')
    setResults([])
    setSuggestion(null)
    setActiveIndex(-1)
    const timeout = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS)

    try {
      const found = await searchPlaces(query, controller.signal)
      // Asked before "done" is set, so screen readers hear "No places
      // found" once, with the suggestion, instead of twice.
      const corrected = found.length
        ? null
        : await findSuggestion(query, controller.signal)
      if (controllerRef.current !== controller) return
      setResults(found)
      setSuggestion(corrected)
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
    setSuggestion(null)
    setActiveIndex(-1)
  }

  return {
    status,
    results,
    suggestion,
    activeIndex,
    search,
    moveActive,
    close,
  }
}
