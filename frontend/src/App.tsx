import { Route, Routes } from 'react-router'
import Banner from './components/Banner'
import SearchPage from './pages/SearchPage'
import SightingDetailPage from './pages/SightingDetailPage'
import './App.css'

function App() {
  return (
    <>
      <Banner />
      <main className="app">
        <Routes>
          <Route path="/" element={<SearchPage />} />
          <Route path="/sightings/:id" element={<SightingDetailPage />} />
        </Routes>
      </main>
    </>
  )
}

export default App
