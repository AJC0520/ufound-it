import {
  MapContainer,
  Marker,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet'
import { useEffect, useId } from 'react'
import { markerIcon } from '../utils/marker-icon'
import 'leaflet/dist/leaflet.css'
import { CtrlScrollZoom, KeyboardZoom } from './MapControls'
import MapLabel from './MapLabel'
import './LocationPicker.css'

interface LocationPickerProps {
  position: [number, number] | null
  onPositionChange: (position: [number, number]) => void
  /**
   * Moves the map to a place chosen outside it, such as from the place
   * search. A new object moves it again, even to the same place.
   */
  showPlace?: { position: [number, number] } | null
}

// The map is only moved for places found by name. For a click the marker is
// already under the pointer, and moving the map would shift it away.
function MapMover({ target }: { target: { position: [number, number] } }) {
  const map = useMap()
  useEffect(() => {
    map.flyTo(target.position, 10)
  }, [map, target])
  return null
}

function MapClickHandler({
  onPositionChange,
}: Pick<LocationPickerProps, 'onPositionChange'>) {
  useMapEvents({
    click: (event) => onPositionChange([event.latlng.lat, event.latlng.lng]),
  })
  return null
}

/**
 * Lets keyboard users place the pin. The arrow keys move the map (Leaflet
 * does that), and Enter or Space pins the middle of it, where the
 * crosshair is shown while the map has keyboard focus.
 */
function KeyboardPin({
  onPositionChange,
}: Pick<LocationPickerProps, 'onPositionChange'>) {
  const map = useMap()
  useEffect(() => {
    const container = map.getContainer()
    function handleKeyDown(event: KeyboardEvent) {
      // Only the map itself, not the zoom buttons or links inside it.
      if (event.target !== container) return
      if (event.key !== 'Enter' && event.key !== ' ') return
      // Space would otherwise scroll the page.
      event.preventDefault()
      // After panning past the date line the centre can lie outside
      // -180 to 180, which the API rejects.
      const { lat, lng } = map.getCenter().wrap()
      onPositionChange([lat, lng])
    }
    container.addEventListener('keydown', handleKeyDown)
    return () => container.removeEventListener('keydown', handleKeyDown)
  }, [map, onPositionChange])
  return null
}

function LocationPicker({
  position,
  onPositionChange,
  showPlace,
}: LocationPickerProps) {
  const hintId = useId()
  return (
    <div className="location-picker">
      <MapContainer
        center={[20, 0]}
        zoom={2}
        minZoom={2}
        // Switched on while Ctrl is held, see CtrlScrollZoom, so scrolling
        // down the form passes over the map.
        scrollWheelZoom={false}
        keyboard
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <MapLabel
          label="Choose sighting location on map"
          describedBy={hintId}
        />
        <CtrlScrollZoom />
        <KeyboardZoom />
        <MapClickHandler onPositionChange={onPositionChange} />
        <KeyboardPin onPositionChange={onPositionChange} />
        {showPlace && <MapMover target={showPlace} />}
        {/* Clicking the marker does nothing, so it is not made a button. */}
        {position && (
          <Marker
            position={position}
            icon={markerIcon}
            alt="Selected location"
            keyboard={false}
          />
        )}
      </MapContainer>
      {/* Both are shown only while the map has keyboard focus, see the CSS.
          The hint is also the map's description for screen readers, which
          read it even while it is hidden. */}
      <div className="location-picker__crosshair" aria-hidden="true" />
      <p id={hintId} className="location-picker__hint">
        Move the map with the arrow keys and zoom with + and -, then press Enter
        or Space to place the pin in the middle.
      </p>
    </div>
  )
}

export default LocationPicker
