import './Banner.css'
import { Link } from 'react-router'

function Banner() {
  return (
    <header className="banner">
      <nav className="banner__content" aria-label="Main">
        <Link className="banner__title" to="/">
          <span className="banner__ufo">UFO</span>und it
        </Link>
        <Link className="banner__submit" to="/submit">
          Report a sighting
        </Link>
      </nav>
    </header>
  )
}

export default Banner
