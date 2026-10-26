import L from 'leaflet'
import { MapContainer, Marker, Popup, TileLayer } from 'react-leaflet'
import type { UfoSighting } from '../types/ufo-sighting'
import { formatLocation } from '../utils/format-sighting'
import MapLabel from './MapLabel'
import 'leaflet/dist/leaflet.css'
import './SightingMap.css'

import markerIcon from 'leaflet/dist/images/marker-icon.png'
import markerIconRetina from 'leaflet/dist/images/marker-icon-2x.png'
import markerShadow from 'leaflet/dist/images/marker-shadow.png'

// Leaflet's default icon resolves image paths at runtime, which breaks
// under Vite's bundling, so the icon is built from imported assets.
const marker = L.icon({
  iconUrl: markerIcon,
  iconRetinaUrl: markerIconRetina,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
})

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
        // Scroll-wheel zoom stays off even when interactive so scrolling
        // the page over the map doesn't get hijacked.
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
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        {interactive && <MapLabel label={`Map showing ${location}`} />}
        <Marker position={position} icon={marker} alt={location}>
          <Popup>{location}</Popup>
        </Marker>
      </MapContainer>
    </div>
  )
}

export default SightingMap
