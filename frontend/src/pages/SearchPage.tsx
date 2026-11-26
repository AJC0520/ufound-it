import { Lightbulb } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef } from 'react'
import { FavoriteButton } from '../components/FavoriteButton'
import HomeSplash from '../components/HomeSplash'
import SearchBar from '../components/SearchBar'
import SearchFilters from '../components/SearchFilters'
import SightingList from '../components/SightingList'
import ViewToggle from '../components/ViewToggle'
import { useDocumentTitle } from '../hooks/use-document-title'
import {
  SEARCH_CONTROLS_ID,
  useSearchPageMemory,
} from '../hooks/use-search-page-memory'
import { useSightingSearch } from '../hooks/use-sighting-search'
import './SearchPage.css'

// Leaflet and the map are only fetched when someone opens the map.
const SightingClusterMap = lazy(
  () => import('../components/SightingClusterMap'),
)

function SearchPage() {
  const {
    view,
    setView,
    showArea,
    mapView,
    setMapView,
    area,
    mapSearch,
    query,
    setQuery,
    sort,
    setSort,
    filters,
    setFilter,
    clearFilters,
    shapeCounts,
    countryCounts,
    results,
    totalCount,
    totalCountCapped,
    suggestion,
    loading,
    error,
    retry,
    hasNextPage,
    loadMore,
    loadingMore,
    loadMoreFailed,
  } = useSightingSearch()
  // Coming back from a sighting returns to the same place on the page.
  useSearchPageMemory()

  // Pressing a group on the map opens the list. The map is gone then, so
  // focus goes to the results heading, which also gets the new count read out.
  const focusResults = useRef(false)
  useEffect(() => {
    if (view === 'list' && focusResults.current) {
      focusResults.current = false
      document.getElementById('results-heading')?.focus()
    }
  }, [view])

  // Including the search tells tabs and history entries apart, so going
  // back to an earlier search is easier.
  const search = query.trim()
  useDocumentTitle(search ? `Sightings matching “${search}”` : 'Sightings')

  return (
    <>
      <HomeSplash />
      <div className="search-page__controls" id={SEARCH_CONTROLS_ID}>
        <SearchBar
          query={query}
          onQueryChange={setQuery}
          sort={sort}
          onSortChange={setSort}
          showSort={view === 'list'}
        />
        <SearchFilters
          filters={filters}
          shapeCounts={shapeCounts}
          countryCounts={countryCounts}
          onChange={setFilter}
          onClear={clearFilters}
        />
      </div>
      {/* Always there, so screen readers hear the suggestion when it comes. */}
      <div className="search-page__suggestion" aria-live="polite">
        {suggestion && (
          <p>
            <Lightbulb aria-hidden="true" size={18} />
            <span>
              No sightings match “{search}”. Did you mean{' '}
              {/* A button, since it changes the search on this page rather
                  than going somewhere. It disappears once the new results
                  come, so focus goes back to the search box. */}
              <button
                type="button"
                onClick={() => {
                  setQuery(suggestion)
                  document.getElementById('sighting-search')?.focus()
                }}
              >
                {suggestion}
              </button>
              ?
            </span>
          </p>
        )}
      </div>
      <ViewToggle view={view} onChange={setView} />
      {view === 'map' ? (
        <Suspense
          fallback={<p className="sighting-results__message">Loading map…</p>}
        >
          <SightingClusterMap
            search={mapSearch}
            initialView={mapView ?? undefined}
            initialArea={area ?? undefined}
            onViewChange={setMapView}
            onShowArea={(area) => {
              focusResults.current = true
              showArea(area)
            }}
          />
        </Suspense>
      ) : (
        // An h2, since the splash heading above is the page's h1.
        <SightingList
          headingLevel={2}
          sightings={results}
          totalCount={totalCount}
          totalCountCapped={totalCountCapped}
          loading={loading}
          error={Boolean(error)}
          onRetry={retry}
          hasNextPage={hasNextPage}
          loadingMore={loadingMore}
          loadMoreFailed={loadMoreFailed}
          onLoadMore={loadMore}
          renderActions={(sighting, titleId) => (
            <FavoriteButton sighting={sighting} describedBy={titleId} />
          )}
        />
      )}
    </>
  )
}

export default SearchPage
