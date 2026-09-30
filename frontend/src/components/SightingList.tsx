import L from 'leaflet'
import {
  MapContainer,
  Marker,
  Popup,
  TileLayer,
} from 'react-leaflet'
import type { UfoSighting } from '../types/ufo-sighting'
import './SightingList.css'
import 'leaflet/dist/leaflet.css'

import markerIcon from 'leaflet/dist/images/marker-icon.png'
import markerIconRetina from 'leaflet/dist/images/marker-icon-2x.png'
import markerShadow from 'leaflet/dist/images/marker-shadow.png'

const marker = L.icon({
  iconUrl: markerIcon,
  iconRetinaUrl: markerIconRetina,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
})

interface SightingListProps {
  sightings: UfoSighting[]
}

function formatDate(date: string) {
  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
  }).format(new Date(date))
}

function formatDuration(seconds: number) {
  if (seconds < 60) return `${seconds} sec`

  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = seconds % 60
  if (remainingSeconds === 0) return `${minutes} min`

  return `${minutes} min ${remainingSeconds} sec`
}

function formatLocation(sighting: UfoSighting) {
  const region = [sighting.state, sighting.country]
    .filter(Boolean)
    .join(', ')
    .toUpperCase()

  return region ? `${sighting.city}, ${region}` : sighting.city
}

function SightingMap({ sighting }: { sighting: UfoSighting }) {
  return (
    <div className="sighting-map" aria-label={`Map showing ${sighting.city}`}>
      <MapContainer
        center={[sighting.latitude, sighting.longitude]}
        zoom={10}
        scrollWheelZoom={false}
        dragging={false}
        zoomControl={false}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <Marker position={[sighting.latitude, sighting.longitude]} icon={marker}>
          <Popup>{formatLocation(sighting)}</Popup>
        </Marker>
      </MapContainer>
    </div>
  )
}

function SightingList({ sightings }: SightingListProps) {
  return (
    <section className="sighting-results" aria-labelledby="results-heading">
      <div className="sighting-results__header">
        <h1 id="results-heading">Sightings</h1>
        <p aria-live="polite">
          {sightings.length} {sightings.length === 1 ? 'result' : 'results'}
        </p>
      </div>

      {sightings.length === 0 ? (
        <p className="sighting-results__empty">
          No sightings match your search. Try another city, shape or description.
        </p>
      ) : (
        <ul className="sighting-list">
          {sightings.map((sighting) => (
            <li className="sighting-list__item" key={sighting.id}>
              <SightingMap sighting={sighting} />
              <article className="sighting-list__content">
                <div className="sighting-list__topline">
                  <h2>{formatLocation(sighting)}</h2>
                  <time dateTime={sighting.datetime}>
                    {formatDate(sighting.datetime)}
                  </time>
                </div>
                <dl className="sighting-list__details">
                  <div>
                    <dt>Shape</dt>
                    <dd>{sighting.shape}</dd>
                  </div>
                  <div>
                    <dt>Duration</dt>
                    <dd>{formatDuration(sighting.durationSeconds)}</dd>
                  </div>
                </dl>
                <p>{sighting.comments}</p>
              </article>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default SightingList