import { lazy, Suspense } from 'react'
import HomeSplash from '../components/HomeSplash'
import SearchBar from '../components/SearchBar'
import SearchFilters from '../components/SearchFilters'
import SightingList from '../components/SightingList'
import ViewToggle from '../components/ViewToggle'
import { useDocumentTitle } from '../hooks/use-document-title'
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
    mapSearch,
    query,
    setQuery,
    sort,
    setSort,
    filters,
    setFilter,
    clearFilters,
    results,
    totalCount,
    totalCountCapped,
    loading,
    error,
    retry,
    hasNextPage,
    loadMore,
    loadingMore,
    loadMoreFailed,
  } = useSightingSearch()

  // Including the search tells tabs and history entries apart, so going
  // back to an earlier search is easier.
  const search = query.trim()
  useDocumentTitle(search ? `Sightings matching “${search}”` : 'Sightings')

  return (
    <>
      <HomeSplash />
      <div className="search-page__controls">
        <SearchBar
          query={query}
          onQueryChange={setQuery}
          sort={sort}
          onSortChange={setSort}
          showSort={view === 'list'}
        />
        <SearchFilters
          filters={filters}
          onChange={setFilter}
          onClear={clearFilters}
        />
      </div>
      <ViewToggle view={view} onChange={setView} />
      {view === 'map' ? (
        <Suspense
          fallback={<p className="sighting-results__message">Loading map…</p>}
        >
          <SightingClusterMap search={mapSearch} />
        </Suspense>
      ) : (
        <SightingList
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
        />
      )}
    </>
  )
}

export default SearchPage
