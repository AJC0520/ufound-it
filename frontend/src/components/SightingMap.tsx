import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet'
import type { UfoSighting } from '../types/ufo-sighting'
import { formatLocation } from '../utils/format-sighting'
import { markerIcon } from '../utils/marker-icon'
import { CtrlScrollZoom, KeyboardZoom } from './MapControls'
import MapLabel from './MapLabel'
import 'leaflet/dist/leaflet.css'
import './SightingMap.css'

interface SightingMapProps {
  sighting: UfoSighting
  /** Static thumbnails in lists; pannable and zoomable on the detail page. */
  interactive?: boolean
  zoom?: number
  className?: string
}

function SightingMap({
  sighting,
  interactive = false,
  zoom = 10,
  className,
}: SightingMapProps) {
  const classNames = ['sighting-map', className].filter(Boolean).join(' ')

  // Leaflet throws on a null position, so show a placeholder instead.
  if (sighting.latitude === null || sighting.longitude === null) {
    return (
      <div className={`${classNames} sighting-map--empty`}>
        <p>No map location</p>
      </div>
    )
  }

  const position: [number, number] = [sighting.latitude, sighting.longitude]
  const location = formatLocation(sighting)

  return (
    // A thumbnail repeats the location in the heading link next to it, and
    // its marker and attribution links would add three Tab stops to every
    // result, so inert hides it from the keyboard and screen readers.
    <div className={classNames} inert={!interactive}>
      <MapContainer
        center={position}
        zoom={zoom}
        // Switched on while Ctrl is held when interactive, see
        // CtrlScrollZoom, so scrolling the page over the map isn't caught.
        scrollWheelZoom={false}
        dragging={interactive}
        zoomControl={interactive}
        doubleClickZoom={interactive}
        touchZoom={interactive}
        boxZoom={interactive}
        // Without keyboard handling Leaflet adds no tab stop, so static
        // thumbnails don't make keyboard users tab through every map.
        keyboard={interactive}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {interactive && <MapLabel label={`Map showing ${location}`} />}
        {interactive && <CtrlScrollZoom />}
        {interactive && <KeyboardZoom />}
        <Marker position={position} icon={markerIcon} alt={location}>
          <Popup>{location}</Popup>
        </Marker>
      </MapContainer>
    </div>
  )
}

export default SightingMap
