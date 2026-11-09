import './Banner.css'
import { Link, NavLink } from 'react-router'
import { UserRound } from 'lucide-react'
import { useTheme, type Theme } from '../hooks/use-theme'

// The two versions of the logo, one for each background. Decorative, since
// the link it sits in already says "UFOund it".
function Logo({ theme }: { theme: Theme }) {
  if (theme === 'dark') {
    return (
      <svg className="banner__logo" viewBox="16 30 88 80" aria-hidden="true">
        <polygon
          points="47,57 73,57 88,108 32,108"
          fill="#B6F24A"
          opacity="0.22"
        />
        <path
          d="M60 106 C60 106 49 93 49 86 a11 11 0 0 1 22 0 C71 93 60 106 60 106 Z"
          fill="#B6F24A"
        />
        <circle cx="60" cy="86" r="4" fill="#0E1430" />
        <path d="M43 47 a17 15 0 0 1 34 0 Z" fill="#E9F3FF" />
        <ellipse cx="60" cy="50" rx="42" ry="10" fill="#C9D3E6" />
        <ellipse cx="60" cy="48" rx="42" ry="7" fill="#E9F3FF" />
        <circle cx="34" cy="52" r="2.6" fill="#B6F24A" />
        <circle cx="60" cy="55" r="2.6" fill="#B6F24A" />
        <circle cx="86" cy="52" r="2.6" fill="#B6F24A" />
      </svg>
    )
  }

  return (
    <svg className="banner__logo" viewBox="16 30 88 80" aria-hidden="true">
      <polygon
        points="47,57 73,57 88,108 32,108"
        fill="#3F7A12"
        opacity="0.18"
      />
      <path
        d="M60 106 C60 106 49 93 49 86 a11 11 0 0 1 22 0 C71 93 60 106 60 106 Z"
        fill="#3F7A12"
      />
      <circle cx="60" cy="86" r="4" fill="#FFFFFF" />
      <path d="M43 47 a17 15 0 0 1 34 0 Z" fill="#0E1430" />
      <ellipse cx="60" cy="50" rx="42" ry="10" fill="#0E1430" />
      <circle cx="34" cy="51" r="2.6" fill="#B6F24A" />
      <circle cx="60" cy="54" r="2.6" fill="#B6F24A" />
      <circle cx="86" cy="51" r="2.6" fill="#B6F24A" />
    </svg>
  )
}

function Banner() {
  const { theme, toggleTheme } = useTheme()

  return (
    <header className="banner">
      <div className="banner__content">
        <nav className="banner__nav" aria-label="Main">
          <Link className="banner__title" to="/">
            <Logo theme={theme} />
            <span>
              <span className="banner__ufo">UFO</span>und it
            </span>
          </Link>
          <div className="banner__actions">
            <span className="banner__profile-control">
              <NavLink
                className="banner__profile"
                to="/profile"
                aria-label="Profile"
                aria-describedby="profile-link-tooltip"
              >
                <UserRound size={20} strokeWidth={1.8} aria-hidden="true" />
                <span className="banner__profile-label">Profile</span>
              </NavLink>
              <span
                className="banner__tooltip"
                id="profile-link-tooltip"
                role="tooltip"
              >
                Your sightings
              </span>
            </span>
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
