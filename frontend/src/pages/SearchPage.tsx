import SearchBar from '../components/SearchBar'
import SightingList from '../components/SightingList'
import { useSightingSearch } from '../hooks/use-sighting-search'

function SearchPage() {
  const { query, setQuery, sort, setSort, results } = useSightingSearch()

  return (
    <>
      <SearchBar
        query={query}
        onQueryChange={setQuery}
        sort={sort}
        onSortChange={setSort}
      />
      <SightingList sightings={results} />
    </>
  )
}

export default SearchPage
