import { Route, Routes } from 'react-router'
import Banner from './components/Banner'
import SearchBar from './components/SearchBar'
import SightingList from './components/SightingList'
import { useSightingSearch } from './hooks/use-sighting-search'
import './App.css'

function App() {
  return (
    <main className="app">
      <Routes>
        <Route path="/" element={<SearchPage />} />
        <Route path="/sightings/:id" element={<SightingDetailPage />} />
      </Routes>
    </main>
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
