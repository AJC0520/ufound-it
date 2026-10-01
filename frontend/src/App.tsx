import Banner from './components/Banner'
import SearchBar from './components/SearchBar'
import SightingList from './components/SightingList'
import { useSightingSearch } from './hooks/use-sighting-search'
import './App.css'

function App() {
  const { query, setQuery, sort, setSort, results } = useSightingSearch()

  return (
    <>
      <Banner />
      <main className="app">
        <SearchBar
          query={query}
          onQueryChange={setQuery}
          sort={sort}
          onSortChange={setSort}
        />
        <SightingList sightings={results} />
      </main>
    </>
  )
}

export default App
