import './MapCredit.css'

/** The thumbnails are OpenStreetMap tiles, which must be credited. */
function MapCredit() {
  return (
    <p className="map-credit">
      Map pictures ©{' '}
      <a href="https://www.openstreetmap.org/copyright">
        OpenStreetMap contributors
      </a>
    </p>
  )
}

export default MapCredit
