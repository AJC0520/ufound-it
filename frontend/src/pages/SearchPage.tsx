import HomeSplash from '../components/HomeSplash'
import SearchBar from '../components/SearchBar'
import SearchFilters from '../components/SearchFilters'
import SightingList from '../components/SightingList'
import { useDocumentTitle } from '../hooks/use-document-title'
import { useSightingSearch } from '../hooks/use-sighting-search'
import './SearchPage.css'

function SearchPage() {
  const {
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
        />
        <SearchFilters
          filters={filters}
          shapeCounts={shapeCounts}
          countryCounts={countryCounts}
          onChange={setFilter}
          onClear={clearFilters}
        />
      </div>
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
    </>
  )
}

export default SearchPage
