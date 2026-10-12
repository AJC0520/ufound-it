import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router'
import BackendStatus from './components/BackendStatus'
import Banner from './components/Banner'
import SearchPage from './pages/SearchPage'
import './App.css'

// Only the landing page is in the first download. The other pages are
// fetched when their route is first visited, including by direct link.
const SightingDetailPage = lazy(() => import('./pages/SightingDetailPage'))
const SubmitSightingPage = lazy(() => import('./pages/SubmitSightingPage'))

function App() {
  return (
    <>
      <Banner />
      <main className="app">
        <Suspense fallback={<p role="status">Loading…</p>}>
          <Routes>
            <Route path="/" element={<SearchPage />} />
            <Route path="/sightings/:id" element={<SightingDetailPage />} />
            <Route path="/submit" element={<SubmitSightingPage />} />
          </Routes>
        </Suspense>
      </main>
      <footer>
        <BackendStatus />
      </footer>
    </>
  )
}

export default App
