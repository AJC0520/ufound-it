import './Banner.css'
import { Link } from 'react-router'
import { useTheme } from '../hooks/use-theme'

function Banner() {
  const { theme, toggleTheme } = useTheme()

  return (
    <header className="banner">
      <div className="banner__content">
        <nav className="banner__nav" aria-label="Main">
          <Link className="banner__title" to="/">
            <span className="banner__ufo">UFO</span>und it
          </Link>
          <Link className="banner__submit" to="/submit">
            Report a sighting
          </Link>
        </nav>
        {/* A switch, so screen readers say "Dark mode, switch, on" while
            sighted users see the highlighted icon. The label is only for
            screen readers, since the icons speak for themselves. A
            <button> keeps it in the Tab order and lets Space and Enter
            flip it. */}
        <button
          type="button"
          role="switch"
          className="banner__theme"
          aria-label="Dark mode"
          aria-checked={theme === 'dark'}
          onClick={toggleTheme}
        >
          <span className="banner__theme-thumb" aria-hidden="true" />
          <svg
            className="banner__theme-icon banner__theme-icon--moon"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
          </svg>
          <svg
            className="banner__theme-icon banner__theme-icon--sun"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
          </svg>
        </button>
      </div>
    </header>
  )
}

export default Banner
