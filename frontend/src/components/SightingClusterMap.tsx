import { useQuery } from '@apollo/client/react'
import L from 'leaflet'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  MapContainer,
  Marker,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet'
import { useLocation, useNavigate } from 'react-router'
import {
  SIGHTING_CLUSTERS_QUERY,
  type SightingCluster,
  type SightingClustersVariables,
} from '../graphql/queries'
import { useMediaQuery } from '../hooks/use-media-query'
import { createRetry } from '../utils/create-retry'
import MapLabel from './MapLabel'
import 'leaflet/dist/leaflet.css'
import './SightingClusterMap.css'

// The world, so the map can't be dragged into the repeated copies of it.
// The server then never gets longitudes outside -180 to 180.
const WORLD: L.LatLngBoundsLiteral = [
  [-90, -180],
  [90, 180],
]
const START_VIEW = { center: [25, 0] as [number, number], zoom: 2 }
// How many zoom levels a click on a group goes in.
const ZOOM_STEP = 2

interface Viewport {
  zoom: number
  bounds: NonNullable<SightingClustersVariables['bounds']>
}

// About 11 m. Rounded so a tiny pan reuses the answer already in the cache,
// but fine enough for the deepest zoom, where the screen is about 300 m wide.
const round = (value: number) => Math.round(value * 1e4) / 1e4

function readViewport(map: L.Map): Viewport {
  const bounds = map.getBounds()
  return {
    zoom: Math.round(map.getZoom()),
    bounds: {
      south: round(Math.max(bounds.getSouth(), -90)),
      west: round(Math.max(bounds.getWest(), -180)),
      north: round(Math.min(bounds.getNorth(), 90)),
      east: round(Math.min(bounds.getEast(), 180)),
    },
  }
}

/**
 * Stops the map from zooming out past the point where the world fills it.
 * A fixed minimum zoom leaves grey bars on either side of the world on wide
 * screens, since each zoom level doubles the width of the world.
 */
function FitWorld() {
  const map = useMap()
  const fit = useCallback(() => {
    const minZoom = map.getBoundsZoom(WORLD, true)
    map.setMinZoom(minZoom)
    if (map.getZoom() < minZoom) map.setZoom(minZoom, { animate: false })
  }, [map])

  useEffect(fit, [fit])
  useMapEvents({ resize: fit })
  return null
}

const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent)
const HINT_MS = 1500

/**
 * Zooms with the scroll wheel only while Ctrl (or ⌘) is held. The map is
 * tall, so a wheel that always zoomed it would catch the page's scrolling
 * every time the pointer passed over it. Leaflet's own wheel zoom is used,
 * switched on while the key is down, so it keeps its smoothing and doesn't
 * ask the server again for every tick. Scrolling without the key moves the
 * page as usual and shows a short hint.
 */
function CtrlScrollZoom() {
  const map = useMap()
  const [hint, setHint] = useState(false)
  const timer = useRef<number>(undefined)

  useEffect(() => {
    const container = map.getContainer()
    const enable = (event: KeyboardEvent) => {
      if (event.key === 'Control' || event.key === 'Meta') {
        map.scrollWheelZoom.enable()
      }
    }
    const disable = () => map.scrollWheelZoom.disable()
    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) return
      setHint(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setHint(false), HINT_MS)
    }

    document.addEventListener('keydown', enable)
    document.addEventListener('keyup', disable)
    // The key can be let go while another window has focus.
    window.addEventListener('blur', disable)
    container.addEventListener('wheel', onWheel, { passive: true })
    return () => {
      document.removeEventListener('keydown', enable)
      document.removeEventListener('keyup', disable)
      window.removeEventListener('blur', disable)
      container.removeEventListener('wheel', onWheel)
      window.clearTimeout(timer.current)
    }
  }, [map])

  // Only for those with a mouse, who can't be told by the screen reader
  // anyway, so it is hidden from it. The zoom buttons and the keyboard do
  // the same.
  return (
    <div className="cluster-map__hint" aria-hidden="true" data-shown={hint}>
      Hold {isMac ? '⌘' : 'Ctrl'} and scroll to zoom the map
    </div>
  )
}

/** Tells the page which part of the world is showing, now and after moves. */
function ViewportWatcher({ onChange }: { onChange: (v: Viewport) => void }) {
  const map = useMap()
  useEffect(() => onChange(readViewport(map)), [map, onChange])
  useMapEvents({ moveend: () => onChange(readViewport(map)) })
  return null
}

const formatCount = (count: number) =>
  count >= 1000
    ? `${(count / 1000).toFixed(count >= 10_000 ? 0 : 1).replace('.0', '')}k`
    : String(count)

// The size grows with the logarithm of the count, since the largest groups
// are thousands of times bigger than the smallest. The range is narrow, so
// the biggest ones don't cover their neighbours.
function clusterIcon(count: number) {
  const size = Math.round(24 + 4 * Math.log10(count))
  return L.divIcon({
    className: `cluster-marker${count === 1 ? ' cluster-marker--single' : ''}`,
    html: count === 1 ? '' : formatCount(count),
    iconSize: [size, size],
  })
}

interface SightingClusterMapProps {
  /** The same search and filters as the list, so the two show the same. */
  search: Pick<SightingClustersVariables, 'search' | 'filter'>
}

/**
 * A map of all sightings that match, grouped on the server so only a few
 * hundred points are downloaded at any zoom. A group zooms in when pressed,
 * and a single sighting opens its page.
 *
 * The groups are not tab stops, since a screen can show hundreds of them.
 * The list is the way to read the sightings with a keyboard or a screen
 * reader, so the page keeps it one button away.
 */
function SightingClusterMap({ search }: SightingClusterMapProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const [viewport, setViewport] = useState<Viewport | null>(null)
  // Leaflet animates zooming and panning on its own, so it is told.
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)')

  const { data, previousData, loading, error, refetch } = useQuery(
    SIGHTING_CLUSTERS_QUERY,
    {
      variables: { ...search, ...viewport! },
      skip: !viewport,
    },
  )
  // Keeps the groups on screen while the next ones load.
  const clusters: SightingCluster[] =
    (data ?? previousData)?.sightingClusters ?? []
  const total = clusters.reduce((sum, cluster) => sum + cluster.count, 0)

  const summary = error
    ? ''
    : !viewport || (loading && clusters.length === 0)
      ? 'Loading…'
      : clusters.length === 0
        ? 'No sightings in this area.'
        : `${total.toLocaleString('en')} ${total === 1 ? 'sighting' : 'sightings'} in this area`

  return (
    <section className="sighting-results" aria-labelledby="results-heading">
      <div className="sighting-results__header">
        <h1 id="results-heading">Sightings</h1>
        <p aria-live="polite">{summary}</p>
      </div>

      {error && (
        <div className="sighting-results__message" role="alert">
          <p>Could not load the map. Check your connection and try again.</p>
          <button
            type="button"
            className="sighting-results__button"
            onClick={createRetry(refetch)}
          >
            Try again
          </button>
        </div>
      )}

      <div className="cluster-map" aria-busy={loading}>
        <MapContainer
          center={START_VIEW.center}
          zoom={START_VIEW.zoom}
          minZoom={2}
          // Quarter steps, so the minimum zoom can fit the world exactly.
          zoomSnap={0.25}
          zoomAnimation={!reducedMotion}
          fadeAnimation={!reducedMotion}
          markerZoomAnimation={!reducedMotion}
          maxBounds={WORLD}
          maxBoundsViscosity={1}
          // Switched on while Ctrl is held, see CtrlScrollZoom.
          scrollWheelZoom={false}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            noWrap
          />
          <MapLabel label="Map of sightings, grouped by area. Press the List button to read them." />
          <FitWorld />
          <CtrlScrollZoom />
          <ViewportWatcher onChange={setViewport} />
          {clusters.map((cluster) => (
            <ClusterMarker
              key={`${cluster.latitude},${cluster.longitude},${cluster.count}`}
              cluster={cluster}
              onOpen={(id) =>
                navigate(`/sightings/${id}`, {
                  state: { fromSearch: location.search },
                })
              }
            />
          ))}
        </MapContainer>
      </div>
    </section>
  )
}

function ClusterMarker({
  cluster,
  onOpen,
}: {
  cluster: SightingCluster
  onOpen: (sightingId: string) => void
}) {
  const map = useMap()
  const position: [number, number] = [cluster.latitude, cluster.longitude]
  // A new icon makes Leaflet replace the marker's element, so it is only
  // made again when the count changes.
  const icon = useMemo(() => clusterIcon(cluster.count), [cluster.count])

  return (
    <Marker
      position={position}
      icon={icon}
      keyboard={false}
      eventHandlers={{
        click: () => {
          if (cluster.count === 1) onOpen(cluster.sightingId)
          else
            map.setView(
              position,
              Math.min(map.getZoom() + ZOOM_STEP, map.getMaxZoom()),
            )
        },
      }}
    />
  )
}

export default SightingClusterMap
