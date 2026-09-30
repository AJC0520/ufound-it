import { useMemo, useState } from 'react'
import { mockSightings } from '../data/mock-sightings'
import type { SightingSortOption } from '../types/ufo-sighting'
import { searchSightings } from '../utils/filter-sightings'
import { useDebouncedValue } from './use-debounced-value'

const SEARCH_DEBOUNCE_MS = 300

/**
 * Owns the search query and sort order and derives the matching sightings.
 * Kept out of the page components so the search bar and the result view
 * can share it, and so the data source can later be swapped for GraphQL.
 */
export function useSightingSearch() {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SightingSortOption>('date-desc')
  const debouncedQuery = useDebouncedValue(query, SEARCH_DEBOUNCE_MS)

  const results = useMemo(
    () => searchSightings(mockSightings, debouncedQuery, sort),
    [debouncedQuery, sort],
  )

  return { query, setQuery, sort, setSort, results }
}
