import { lazy, Suspense } from 'react'
import { Route, Routes } from 'react-router'
import Banner from './components/Banner'
import Footer from './components/Footer'
import SkipLink from './components/SkipLink'
import SearchPage from './pages/SearchPage'
import './App.css'

// Only the landing page is in the first download. The other pages are
// fetched when their route is first visited, including by direct link.
const SightingDetailPage = lazy(() => import('./pages/SightingDetailPage'))
const SubmitSightingPage = lazy(() => import('./pages/SubmitSightingPage'))
const ProfilePage = lazy(() => import('./pages/ProfilePage'))
const EditSightingPage = lazy(() => import('./pages/EditSightingPage'))
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'))

function App() {
  return (
    <>
      <SkipLink targetId="main-content" />
      <Banner />
      {/* tabIndex -1 lets the skip link move focus here without adding
          <main> to the Tab order. */}
      <main className="app" id="main-content" tabIndex={-1}>
        <Suspense fallback={<p role="status">Loading…</p>}>
          <Routes>
            <Route path="/" element={<SearchPage />} />
            <Route path="/sightings/:id" element={<SightingDetailPage />} />
            <Route path="/submit" element={<SubmitSightingPage />} />
            <Route path="/profile" element={<ProfilePage />} />
            <Route path="/sightings/:id/edit" element={<EditSightingPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </main>
      <Footer />
    </>
  )
}

export default App
