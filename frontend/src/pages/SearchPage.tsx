import SearchBar from '../components/SearchBar'
import SightingList from '../components/SightingList'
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
  } = useSightingSearch()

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
      />
    </>
  )
}

export default SearchPage
