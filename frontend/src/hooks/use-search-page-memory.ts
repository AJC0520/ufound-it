import { useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigationType } from 'react-router'

interface SearchPageMemory {
  /** The search, filters and view it was for, as in the URL. */
  search: string
  scrollY: number
}

const STORAGE_KEY = 'search-page-memory'
// How long to wait for the page to grow tall enough to scroll back to, as
// the parts above the results can still be loading.
const RESTORE_TIMEOUT_MS = 1500

/** State for a link back to the search page that should restore it. */
export const RETURN_STATE = { returning: true }

/**
 * State for a link that should show the search and filters, like the one
 * in the footer. They sit under the splash, so the top of the page is not
 * enough, and the link may be clicked far down the search page itself.
 */
export const SHOW_SEARCH_STATE = { showSearch: true }

/** The id of the search and filter bar that SHOW_SEARCH_STATE scrolls to. */
export const SEARCH_CONTROLS_ID = 'search-controls'

function isShowingSearch(state: unknown) {
  return (
    typeof state === 'object' &&
    state !== null &&
    'showSearch' in state &&
    state.showSearch === true
  )
}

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
 * Remembers where the search page was scrolled to when it is left, and
 * scrolls back there when the user comes back: with the browser's back
 * button or a link with RETURN_STATE. Any other visit starts at the top,
 * as a new one should.
 *
 * The rest needs nothing more. Apollo keeps the pages loaded with "Load
 * more" in its cache, so the list is as long as before on the first render,
 * and where the map was is in the URL (see useSightingSearch).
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

  // Runs for every navigation, also within the search page, since each one
  // has a new key. A layout effect, so the page never shows at the old spot.
  useLayoutEffect(() => {
    if (!isShowingSearch(location.state)) return
    document
      .getElementById(SEARCH_CONTROLS_ID)
      ?.scrollIntoView({ block: 'start' })
  }, [location.key, location.state])

  // A layout effect, so it runs before the next page replaces this one and
  // the browser cuts the scroll position down to the new page's height.
  useLayoutEffect(
    () => () => write({ search: search.current, scrollY: window.scrollY }),
    [],
  )
}
