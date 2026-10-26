import SearchBar from '../components/SearchBar'
import SearchFilters from '../components/SearchFilters'
import SightingList from '../components/SightingList'
import { useSightingSearch } from '../hooks/use-sighting-search'

function SearchPage() {
  const {
    query,
    setQuery,
    sort,
    setSort,
    filters,
    setFilter,
    clearFilters,
    results,
    totalCount,
    loading,
    error,
    retry,
    hasNextPage,
    loadMore,
    loadingMore,
    loadMoreFailed,
  } = useSightingSearch()

  return (
    <>
      <SearchBar
        query={query}
        onQueryChange={setQuery}
        sort={sort}
        onSortChange={setSort}
      />
      <SearchFilters
        filters={filters}
        onChange={setFilter}
        onClear={clearFilters}
      />
      <SightingList
        sightings={results}
        totalCount={totalCount}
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
