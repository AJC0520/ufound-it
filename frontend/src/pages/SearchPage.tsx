import SearchBar from '../components/SearchBar'
import SightingList from '../components/SightingList'
import { useDocumentTitle } from '../hooks/use-document-title'
import { useSightingSearch } from '../hooks/use-sighting-search'

function SearchPage() {
  const {
    query,
    setQuery,
    sort,
    setSort,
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

  // Including the search tells tabs and history entries apart, so going
  // back to an earlier search is easier.
  const search = query.trim()
  useDocumentTitle(search ? `Sightings matching “${search}”` : 'Sightings')

  return (
    <>
      <SearchBar
        query={query}
        onQueryChange={setQuery}
        sort={sort}
        onSortChange={setSort}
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
