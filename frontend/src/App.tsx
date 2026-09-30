import SearchBar from './components/SearchBar'
import { useSightingSearch } from './hooks/use-sighting-search'
import './App.css'

function App() {
  const { query, setQuery, sort, setSort } = useSightingSearch()

  return (
    <main className="app">
      <SearchBar
        query={query}
        onQueryChange={setQuery}
        sort={sort}
        onSortChange={setSort}
      />
    </main>
  )
}

export default App
