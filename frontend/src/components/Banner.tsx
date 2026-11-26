import './Banner.css'
import { Link, NavLink } from 'react-router'
import { UserRound } from 'lucide-react'
import { useTheme } from '../hooks/use-theme'
import Logo from './Logo'

function Banner() {
  const { theme, toggleTheme } = useTheme()

  return (
    <header className="banner">
      <div className="banner__content">
        <nav className="banner__nav" aria-label="Main">
          <Link className="banner__title" to="/">
            <Logo className="banner__logo" theme={theme} />
            <span>
              <span className="banner__ufo">UFO</span>und it
            </span>
          </Link>
          <div className="banner__actions">
            <NavLink
              className="banner__profile"
              to="/profile"
              aria-label="Profile"
            >
              <UserRound size={20} strokeWidth={1.8} aria-hidden="true" />
              <span className="banner__profile-label">Profile</span>
            </NavLink>
            {/* Phones show only "Report" (Banner.css), but screen readers
                always read the whole name. The space is outside the hidden
                part, since some name calculations drop it from there. */}
            <Link className="banner__submit" to="/submit">
              Report <span className="banner__submit-more">a sighting</span>
            </Link>
          </div>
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
