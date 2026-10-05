import { useMemo } from 'react'
import { useSearchParams } from 'react-router'
import {
  isSightingSortOption,
  type SightingSortOption,
} from '../types/ufo-sighting'
import { searchSightings } from '../utils/filter-sightings'
import { useDebouncedValue } from './use-debounced-value'
import { useSightings } from './use-sightings'

const SEARCH_DEBOUNCE_MS = 300
const DEFAULT_SORT: SightingSortOption = 'date-desc'

/**
 * Owns the search query and sort order and derives the matching sightings.
 * Both live in the URL (?q=...&sort=...) so they survive navigating to a
 * detail page and back, a page refresh, and can be shared as a link.
 */
export function useSightingSearch() {
  const sightings = useSightings()
  const [searchParams, setSearchParams] = useSearchParams()

  const query = searchParams.get('q') ?? ''
  const sortParam = searchParams.get('sort')
  const sort = isSightingSortOption(sortParam) ? sortParam : DEFAULT_SORT

  // Replace instead of push so each keystroke doesn't add a history entry.
  function updateParam(key: string, value: string, defaultValue: string) {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        if (value === defaultValue) next.delete(key)
        else next.set(key, value)
        return next
      },
      { replace: true },
    )
  }

  const setQuery = (nextQuery: string) => updateParam('q', nextQuery, '')
  const setSort = (nextSort: SightingSortOption) =>
    updateParam('sort', nextSort, DEFAULT_SORT)

  const debouncedQuery = useDebouncedValue(query, SEARCH_DEBOUNCE_MS)

  const results = useMemo(
    () => searchSightings(sightings, debouncedQuery, sort),
    [debouncedQuery, sightings, sort],
  )

  return { query, setQuery, sort, setSort, results }
}
