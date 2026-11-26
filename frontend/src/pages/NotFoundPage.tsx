import { Link } from 'react-router'
import { useDocumentTitle } from '../hooks/use-document-title'
import './NotFoundPage.css'

/**
 * The saucer from the logo beaming up a sheet of paper: the missing page.
 * Decorative, since the heading and the sentence say what happened.
 */
function AbductedPage() {
  return (
    <svg
      className="not-found__scene"
      viewBox="0 0 240 200"
      aria-hidden="true"
      focusable="false"
    >
      <g className="not-found__stars">
        <circle cx="28" cy="30" r="1.6" />
        <circle cx="206" cy="22" r="1.2" />
        <circle cx="186" cy="70" r="1.6" />
        <circle cx="46" cy="88" r="1.2" />
        <circle cx="222" cy="118" r="1.4" />
        <circle cx="18" cy="140" r="1.4" />
      </g>
      <ellipse className="not-found__ground" cx="120" cy="186" rx="52" ry="6" />
      <g className="not-found__ufo">
        <polygon
          className="not-found__beam"
          points="104,62 136,62 172,186 68,186"
        />
        <g className="not-found__paper">
          <path d="M108 128 h18 l8 8 v28 h-26 Z" />
          <path className="not-found__fold" d="M126 128 v8 h8" />
          <path
            className="not-found__lines"
            d="M113 143 h16 M113 150 h16 M113 157 h10"
          />
        </g>
        {/* The logo's saucer, moved and scaled to sit above the beam. */}
        <g transform="translate(36 6) scale(1.4)">
          <path className="not-found__dome" d="M43 47 a17 15 0 0 1 34 0 Z" />
          <ellipse
            className="not-found__hull"
            cx="60"
            cy="50"
            rx="42"
            ry="10"
          />
          <ellipse className="not-found__deck" cx="60" cy="48" rx="42" ry="7" />
          <circle className="not-found__light" cx="34" cy="52" r="2.6" />
          <circle className="not-found__light" cx="60" cy="55" r="2.6" />
          <circle className="not-found__light" cx="86" cy="52" r="2.6" />
        </g>
      </g>
    </svg>
  )
}

/**
 * Shown for an address that matches no route, such as a mistyped link.
 * Without it the space between the header and the footer was left empty,
 * with nothing saying why. It links to the two places most visitors want.
 */
function NotFoundPage() {
  useDocumentTitle('Page not found')

  return (
    <section className="not-found">
      <AbductedPage />
      <p className="not-found__code">Error 404</p>
      <h1>Page not found</h1>
      <p>
        Looks like this page was beamed up. The link may be mistyped, or the
        page may have moved.
      </p>
      <div className="not-found__links">
        <Link className="not-found__link not-found__link--primary" to="/">
          Search sightings
        </Link>
        <Link className="not-found__link" to="/submit">
          Report a sighting
        </Link>
      </div>
    </section>
  )
}

export default NotFoundPage
