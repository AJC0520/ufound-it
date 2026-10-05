import './Banner.css'
import { Link } from 'react-router'

function Banner() {
  return (
    <header className="banner">
      <div className="banner__content">
        <Link className="banner__title" to="/">
          <span className="banner__ufo">UFO</span>und it
        </Link>
        <Link className="banner__submit" to="/submit">
          Report a sighting
        </Link>
      </div>
    </header>
  )
}

export default Banner
