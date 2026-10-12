import { useQuery } from '@apollo/client/react'
import { useMemo } from 'react'
import { useSearchParams } from 'react-router'
import { SIGHTINGS_QUERY } from '../graphql/queries'
import {
  isSightingSortOption,
  sightingSortEnum,
  type SightingSortOption,
} from '../types/ufo-sighting'
import { useDebouncedValue } from './use-debounced-value'

const SEARCH_DEBOUNCE_MS = 300
const DEFAULT_SORT: SightingSortOption = 'date-desc'
const PAGE_SIZE = 20

/**
 * Owns the search query and sort order and fetches the matching sightings
 * from the backend, which searches and sorts the whole dataset. Both live
 * in the URL (?q=...&sort=...) so they survive navigating to a detail page
 * and back, a page refresh, and can be shared as a link.
 */
export function useSightingSearch() {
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

  // Trimmed before debouncing so "oslo" and "oslo " share one request and
  // one cache entry. Sort changes are deliberate clicks, so they apply now.
  const debouncedQuery = useDebouncedValue(query.trim(), SEARCH_DEBOUNCE_MS)

  const { data, previousData, loading, error, refetch } = useQuery(
    SIGHTINGS_QUERY,
    {
      variables: {
        search: debouncedQuery || undefined,
        sort: sightingSortEnum[sort],
        first: PAGE_SIZE,
      },
    },
  )

  // While a new search loads, keep showing the previous results instead of
  // emptying the list, so the page doesn't flicker on every search.
  const shownData = data ?? previousData

  const results = useMemo(
    () => shownData?.sightings.edges.map((edge) => edge.node) ?? [],
    [shownData],
  )

  // A failed refetch is shown through `error`, so the rejected promise
  // needs no handling of its own.
  const retry = () => {
    refetch().catch(() => {})
  }

  return {
    query,
    setQuery,
    sort,
    setSort,
    results,
    totalCount: shownData?.sightings.totalCount ?? 0,
    loading,
    error,
    retry,
  }
}
