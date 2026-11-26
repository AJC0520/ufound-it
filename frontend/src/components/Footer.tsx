import './Footer.css'
import { useLayoutEffect } from 'react'
import { Link, useLocation } from 'react-router'
import { SHOW_SEARCH_STATE } from '../hooks/use-search-page-memory'
import { useTheme } from '../hooks/use-theme'
import Logo from './Logo'

// The links are at the bottom of the page, and the router keeps the scroll
// position, so the next page would open far down or at its own footer.
const TO_TOP_STATE = { toTop: true }

function isGoingToTop(state: unknown) {
  return (
    typeof state === 'object' &&
    state !== null &&
    'toTop' in state &&
    state.toTop === true
  )
}

/**
 * The end of every page: the logo, links to the pages and where the
 * sightings and maps come from.
 */
function Footer() {
  const { theme } = useTheme()
  const location = useLocation()

  // After the navigation, not on click, so the search page has saved
  // where it was first and the back button still returns there. Runs for
  // every navigation, since each has a new key, also to the page already open.
  useLayoutEffect(() => {
    if (isGoingToTop(location.state)) window.scrollTo(0, 0)
  }, [location.key, location.state])

  return (
    <footer className="footer">
      {/* Not a link, since the logo in the header already goes home. */}
      <p className="footer__brand">
        <Logo className="footer__logo" theme={theme} />
        <span>
          <span className="footer__ufo">UFO</span>und it
        </span>
      </p>
      {/* Labelled so screen readers can tell it from the header's "Main". */}
      <nav aria-label="Footer">
        <ul className="footer__links">
          <li>
            {/* Scrolls to the search and filters, under the splash. */}
            <Link to="/" state={SHOW_SEARCH_STATE}>
              Search sightings
            </Link>
          </li>
          <li>
            <Link to="/submit" state={TO_TOP_STATE}>
              Report a sighting
            </Link>
          </li>
          <li>
            <Link to="/profile" state={TO_TOP_STATE}>
              Profile
            </Link>
          </li>
        </ul>
      </nav>
      {/* OpenStreetMap is credited next to its maps and map pictures, as
          its attribution guidelines ask, so not here. */}
      <p>
        Sighting reports from the{' '}
        <a href="https://nuforc.org/">National UFO Reporting Center (NUFORC)</a>
      </p>
    </footer>
  )
}

export default Footer
