import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigationType } from 'react-router'

/** Where the map was, so coming back shows the same part of the world. */
export interface MapView {
  center: [number, number]
  zoom: number
}

interface SearchPageMemory {
  /** The search, filters and view it was for, as in the URL. */
  search: string
  scrollY: number
  mapView?: MapView
}

const STORAGE_KEY = 'search-page-memory'
// How long to wait for the page to grow tall enough to scroll back to, as
// the parts above the results can still be loading.
const RESTORE_TIMEOUT_MS = 1500

/** State for a link back to the search page that should restore it. */
export const RETURN_STATE = { returning: true }

function isReturning(state: unknown) {
  return (
    typeof state === 'object' &&
    state !== null &&
    'returning' in state &&
    state.returning === true
  )
}

// Session storage, so it survives a reload but not a new tab. Blocked
// storage only means the page starts at the top.
function read(search: string): SearchPageMemory | null {
  try {
    const memory = JSON.parse(
      sessionStorage.getItem(STORAGE_KEY) ?? 'null',
    ) as SearchPageMemory | null
    return memory?.search === search ? memory : null
  } catch {
    return null
  }
}

function write(memory: SearchPageMemory) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(memory))
  } catch {
    // Storage is blocked or full. Coming back starts at the top.
  }
}

/**
 * Remembers where the search page was scrolled to, and where its map was,
 * when it is left, and puts both back when the user comes back: with the
 * browser's back button or a link with RETURN_STATE. Any other visit starts
 * at the top, as a new one should.
 *
 * The list needs nothing more: Apollo keeps the pages loaded with "Load
 * more" in its cache, so the list is as long as before on the first render.
 */
export function useSearchPageMemory() {
  const location = useLocation()
  const navigationType = useNavigationType()
  // The first page of a visit is also a POP, but has the key "default".
  const returning =
    (navigationType === 'POP' && location.key !== 'default') ||
    isReturning(location.state)
  const [memory] = useState(() => (returning ? read(location.search) : null))

  const search = useRef(location.search)
  const mapView = useRef(memory?.mapView)
  useLayoutEffect(() => {
    search.current = location.search
  }, [location.search])

  // Scrolls back once the page is tall enough. Stops if the user scrolls
  // first, so it never pulls the page away from them.
  useLayoutEffect(() => {
    if (!memory) return
    const target = memory.scrollY
    const until = performance.now() + RESTORE_TIMEOUT_MS
    let frame = 0
    const attempt = () => {
      const room = document.documentElement.scrollHeight - window.innerHeight
      if (room >= target || performance.now() > until) {
        window.scrollTo(0, Math.min(target, room))
        stop()
      } else {
        frame = requestAnimationFrame(attempt)
      }
    }
    const userEvents = ['wheel', 'touchstart', 'keydown', 'pointerdown']
    const stop = () => {
      cancelAnimationFrame(frame)
      for (const type of userEvents) window.removeEventListener(type, stop)
    }
    for (const type of userEvents) {
      window.addEventListener(type, stop, { passive: true })
    }
    attempt()
    return stop
  }, [memory])

  // A layout effect, so it runs before the next page replaces this one and
  // the browser cuts the scroll position down to the new page's height.
  useLayoutEffect(
    () => () =>
      write({
        search: search.current,
        scrollY: window.scrollY,
        mapView: mapView.current,
      }),
    [],
  )

  // The same function every render, so the map doesn't subscribe again.
  const rememberMapView = useCallback((view: MapView) => {
    mapView.current = view
  }, [])

  return {
    /** Where the map should start, if the user came back to it. */
    initialMapView: memory?.mapView,
    rememberMapView,
  }
}
