import L from 'leaflet'
import { MapContainer, Marker, TileLayer, useMapEvents } from 'react-leaflet'
import 'leaflet/dist/leaflet.css'
import MapLabel from './MapLabel'
import './LocationPicker.css'

import markerIcon from 'leaflet/dist/images/marker-icon.png'
import markerIconRetina from 'leaflet/dist/images/marker-icon-2x.png'
import markerShadow from 'leaflet/dist/images/marker-shadow.png'

const marker = L.icon({
  iconUrl: markerIcon,
  iconRetinaUrl: markerIconRetina,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  shadowSize: [41, 41],
})

interface LocationPickerProps {
  position: [number, number] | null
  onPositionChange: (position: [number, number]) => void
}

function MapClickHandler({
  onPositionChange,
}: Pick<LocationPickerProps, 'onPositionChange'>) {
  useMapEvents({
    click: (event) => onPositionChange([event.latlng.lat, event.latlng.lng]),
  })
  return null
}

function LocationPicker({ position, onPositionChange }: LocationPickerProps) {
  return (
    <div className="location-picker">
      <MapContainer
        center={[20, 0]}
        zoom={2}
        minZoom={2}
        scrollWheelZoom
        keyboard
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <MapLabel label="Choose sighting location on map" />
        <MapClickHandler onPositionChange={onPositionChange} />
        {/* Clicking the marker does nothing, so it is not made a button. */}
        {position && (
          <Marker
            position={position}
            icon={marker}
            alt="Selected location"
            keyboard={false}
          />
        )}
      </MapContainer>
    </div>
  )
}

export default LocationPicker
