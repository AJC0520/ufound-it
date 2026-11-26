import { NetworkStatus } from '@apollo/client'
import { useQuery } from '@apollo/client/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import {
  SIGHTINGS_QUERY,
  type MapBounds,
  type SightingFilter,
} from '../graphql/queries'
import {
  isSightingSortOption,
  sightingSortEnum,
  type SightingSortOption,
} from '../types/ufo-sighting'
import { createRetry } from '../utils/create-retry'
import { useDebouncedValue } from './use-debounced-value'

export type ResultsView = 'list' | 'map'

// "south,west,north,east", the way the map area is kept in the URL.
export function formatArea({ south, west, north, east }: MapBounds) {
  return [south, west, north, east].join(',')
}

function parseArea(text: string | null): MapBounds | null {
  const numbers = (text ?? '').split(',').map(Number)
  if (numbers.length !== 4 || !numbers.every(Number.isFinite)) return null
  const [south, west, north, east] = numbers
  // Anything else would match nothing, or fail in the database.
  if (south > north || west > east) return null
  return { south, west, north, east }
}

/**
 * Where the map is, kept in the URL as zoom, lat and lng. Three plain
 * values, since a comma between them would show as %2C in the address.
 */
export interface MapView {
  center: [number, number]
  zoom: number
}

const MAP_VIEW_KEYS = ['zoom', 'lat', 'lng'] as const

function parseMapView(params: URLSearchParams): MapView | null {
  const [zoom, lat, lng] = MAP_VIEW_KEYS.map((key) =>
    params.has(key) ? Number(params.get(key)) : NaN,
  )
  const valid =
    zoom >= 0 && zoom <= 18 && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
  return valid ? { center: [lat, lng], zoom } : null
}

// Each zoom level halves what a pixel covers, so the position gets one more
// decimal about every three levels: none for the world, 5 at the deepest.
function formatMapView({ center: [lat, lng], zoom }: MapView) {
  const digits = Math.min(Math.max(Math.round(zoom * 0.3), 0), 5)
  const round = (value: number) => String(Number(value.toFixed(digits)))
  return { zoom: String(zoom), lat: round(lat), lng: round(lng) }
}

const SEARCH_DEBOUNCE_MS = 300
const DEFAULT_SORT: SightingSortOption = 'date-desc'
// Most people only look at the first results, so a page is kept small, and
// "Load more" adds the next one. Each result carries a description and a map
// picture, so every result left out of the first request is data and tiles
// that are never fetched.
const PAGE_SIZE = 10

/**
 * Owns the search, filters and sort order and fetches matching sightings
 * from the backend. All live in the URL so they survive navigating to a detail page
 * and back, a page refresh, and can be shared as a link.
 */
export function useSightingSearch() {
  const [searchParams, setSearchParams] = useSearchParams()

  // The search box shows what is typed at once. The URL follows a moment
  // later, since React Router updates it in a transition, so a box bound to
  // the URL put back older text while typing fast. `typed` is the latest
  // text, and `written` the texts sent to the URL that it may still pass
  // through on the way there.
  const urlQuery = searchParams.get('q') ?? ''
  const [query, setQueryText] = useState(urlQuery)
  const typed = useRef(urlQuery)
  const written = useRef(new Set<string>())
  useEffect(() => {
    if (urlQuery === typed.current) {
      written.current.clear()
    } else if (!written.current.has(urlQuery)) {
      // Changed by something else, such as the back button.
      typed.current = urlQuery
      setQueryText(urlQuery)
    }
  }, [urlQuery])
  const sortParam = searchParams.get('sort')
  const sort = isSightingSortOption(sortParam) ? sortParam : DEFAULT_SORT
  const filters = {
    shape: [...new Set(searchParams.getAll('shape'))],
    country: [...new Set(searchParams.getAll('country'))],
    from: searchParams.get('from') ?? '',
    to: searchParams.get('to') ?? '',
  }
  // Set by pressing a group on the map that can't be split further. A value
  // that isn't an area is left out, so no chip shows for it.
  const area = parseArea(searchParams.get('area'))
  const filter: SightingFilter = {
    ...(filters.shape.length > 0 && { shape: filters.shape }),
    ...(filters.country.length > 0 && { country: filters.country }),
    ...(filters.from && { dateFrom: filters.from }),
    ...(filters.to && { dateTo: filters.to }),
    ...(area && { bounds: area }),
  }

  const setFilter = (
    key: keyof typeof filters | 'area',
    value: string | string[],
  ) => {
    if (Array.isArray(value)) {
      updateParams(key, value)
    } else {
      updateParam(key, value, '')
    }
  }

  // Opens the list for a part of the map. A new history entry, unlike the
  // filters, so the back button returns to the map.
  function showArea(bounds: MapBounds) {
    setSearchParams((previous) => {
      const next = new URLSearchParams(previous)
      next.set('area', formatArea(bounds))
      next.delete('view')
      return next
    })
  }

  function clearFilters() {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        for (const key of ['shape', 'country', 'from', 'to', 'area']) {
          next.delete(key)
        }
        return next
      },
      { replace: true },
    )
  }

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

  function updateParams(key: string, values: string[]) {
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        next.delete(key)
        for (const value of values) next.append(key, value)
        return next
      },
      { replace: true },
    )
  }

  // Where the map was left, so the back button, a shared link and switching
  // between the list and the map all show the same part of the world.
  // Null, for the whole world, leaves the URL without them.
  const mapView = parseMapView(searchParams)
  const setMapView = (view: MapView | null) => {
    const values = view && formatMapView(view)
    // Every move ends here, so an unchanged view must not navigate.
    const unchanged = MAP_VIEW_KEYS.every(
      (key) => searchParams.get(key) === (values?.[key] ?? null),
    )
    if (unchanged) return
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        for (const key of MAP_VIEW_KEYS) {
          if (values) next.set(key, values[key])
          else next.delete(key)
        }
        return next
      },
      // Moving the map is not a step to go back through.
      { replace: true },
    )
  }

  // The results are a list unless the URL asks for the map.
  const view: ResultsView = searchParams.get('view') === 'map' ? 'map' : 'list'
  const setView = (nextView: ResultsView) =>
    updateParam('view', nextView, 'list')

  const setQuery = (nextQuery: string) => {
    typed.current = nextQuery
    written.current.add(nextQuery)
    setQueryText(nextQuery)
    updateParam('q', nextQuery, '')
  }
  const setSort = (nextSort: SightingSortOption) =>
    updateParam('sort', nextSort, DEFAULT_SORT)

  // Trimmed before debouncing so "oslo" and "oslo " share one request and
  // one cache entry. Sort and filter changes apply immediately.
  const debouncedQuery = useDebouncedValue(query.trim(), SEARCH_DEBOUNCE_MS)

  const {
    data,
    previousData,
    loading,
    error,
    refetch,
    fetchMore,
    networkStatus,
  } = useQuery(SIGHTINGS_QUERY, {
    variables: {
      search: debouncedQuery || undefined,
      ...(Object.keys(filter).length > 0 && { filter }),
      sort: sightingSortEnum[sort],
      first: PAGE_SIZE,
    },
  })

  // While a new search loads, keep showing the previous results instead of
  // emptying the list, so the page doesn't flicker on every search.
  const shownData = data ?? previousData

  const results = useMemo(
    () => shownData?.sightings.edges.map((edge) => edge.node) ?? [],
    [shownData],
  )

  // `loading` is also true while "load more" runs. Telling the two apart
  // keeps the list from dimming when only a page is being added.
  const loadingMore = networkStatus === NetworkStatus.fetchMore

  // Paging uses `data`, not `previousData`, so a click while a new search
  // loads can't fetch page 2 of the old search.
  const pageInfo = data?.sightings.pageInfo

  // Remembers which page failed to load. Comparing it with the current
  // end cursor hides the message once the search changes or a retry works.
  const [failedCursor, setFailedCursor] = useState<string | null>(null)

  const loadMore = () => {
    const after = pageInfo?.endCursor
    if (!after || loading || loadingMore) return
    setFailedCursor(null)
    fetchMore({ variables: { after } }).catch(() => setFailedCursor(after))
  }

  return {
    view,
    setView,
    showArea,
    mapView,
    setMapView,
    // The map starts at it when there is no map view in the URL.
    area,
    // What the map needs to ask for the same sightings as the list.
    mapSearch: {
      search: debouncedQuery || undefined,
      ...(Object.keys(filter).length > 0 && { filter }),
    },
    query,
    setQuery,
    sort,
    setSort,
    filters: { ...filters, area: area ? formatArea(area) : '' },
    setFilter,
    clearFilters,
    shapeCounts: shownData?.sightings.shapeCounts ?? [],
    countryCounts: shownData?.sightings.countryCounts ?? [],
    results,
    totalCount: shownData?.sightings.totalCount ?? 0,
    totalCountCapped: shownData?.sightings.totalCountCapped ?? false,
    // Only for the search just loaded, not kept while the next one loads,
    // since it would suggest a fix for a search that is no longer there.
    suggestion: data?.sightings.suggestion ?? null,
    loading: loading && !loadingMore,
    error,
    retry: createRetry(refetch),
    hasNextPage: pageInfo?.hasNextPage ?? false,
    loadMore,
    loadingMore,
    loadMoreFailed:
      failedCursor !== null && failedCursor === pageInfo?.endCursor,
  }
}
