import { Route, Routes } from 'react-router'
import BackendStatus from './components/BackendStatus'
import Banner from './components/Banner'
import SearchPage from './pages/SearchPage'
import SightingDetailPage from './pages/SightingDetailPage'
import SubmitSightingPage from './pages/SubmitSightingPage'
import './App.css'

function App() {
  return (
    <>
      <Banner />
      <main className="app">
        <Routes>
          <Route path="/" element={<SearchPage />} />
          <Route path="/sightings/:id" element={<SightingDetailPage />} />
          <Route path="/submit" element={<SubmitSightingPage />} />
        </Routes>
      </main>
      <footer>
        <BackendStatus />
      </footer>
    </>
  )
}

export default App
