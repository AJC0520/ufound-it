import { useQuery } from '@apollo/client/react'
import type L from 'leaflet'
import { useMemo, useRef, useState } from 'react'
import { MapContainer, TileLayer } from 'react-leaflet'
import { useLocation, useNavigate } from 'react-router'
import {
  SIGHTING_CLUSTERS_QUERY,
  type MapBounds,
  type SightingCluster,
  type SightingClustersVariables,
} from '../graphql/queries'
import { useMediaQuery } from '../hooks/use-media-query'
import type { MapView } from '../hooks/use-sighting-search'
import { useSightingPreview } from '../hooks/use-sighting-preview'
import { areaAround, clusterKey } from '../utils/cluster-icon'
import { createRetry } from '../utils/create-retry'
import { formatClusterPlace } from '../utils/format-cluster-place'
import ClusterList from './ClusterList'
import ClusterMarker from './ClusterMarker'
import {
  CtrlScrollZoom,
  KeyboardZoom,
  FitWorld,
  ViewportWatcher,
  ViewReporter,
  type Viewport,
} from './MapControls'
import MapLabel from './MapLabel'
import SightingPreview from './SightingPreview'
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

// How close the map starts when it opens at a map area. An area is a few
// dozen metres, which the deepest zoom would fill the map with. This shows
// the streets around it.
const AREA_MAX_ZOOM = 15

/**
 * Where the map starts: where it was left (from the URL), else the map
 * area filter, else the whole world. Only read when the map is made.
 */
function startOf(view?: MapView, area?: MapBounds) {
  if (view) return view
  if (area) {
    return {
      bounds: [
        [area.south, area.west],
        [area.north, area.east],
      ] as L.LatLngBoundsLiteral,
      boundsOptions: { maxZoom: AREA_MAX_ZOOM },
    }
  }
  return START_VIEW
}

interface SightingClusterMapProps {
  /** The same search and filters as the list, so the two show the same. */
  search: Pick<SightingClustersVariables, 'search' | 'filter'>
  /** Opens the list for a group that zooming in can't split. */
  onShowArea: (area: MapBounds) => void
  /** Where to start instead of the whole world, from the URL. */
  initialView?: MapView
  /** The map area filter. The map starts at it if there is no view. */
  initialArea?: MapBounds
  /** Told where the map is after every move, so it can be put back. */
  onViewChange?: (view: MapView | null) => void
}

/**
 * A map of all sightings that match, grouped on the server so only a few
 * hundred points are downloaded at any zoom. A group zooms in when pressed,
 * and a single sighting opens its page.
 *
 * The circles are not tab stops, since a screen can show hundreds of them.
 * The list of the largest groups under the map does the same for the
 * keyboard and screen readers, and the page's own list is one button away.
 */
function SightingClusterMap({
  search,
  onShowArea,
  initialView,
  initialArea,
  onViewChange,
}: SightingClusterMapProps) {
  const navigate = useNavigate()
  const location = useLocation()
  const [viewport, setViewport] = useState<Viewport | null>(null)
  const [map, setMap] = useState<L.Map | null>(null)
  const [hoveredClusterKey, setHoveredClusterKey] = useState<string | null>(
    null,
  )
  const [focusedClusterKey, setFocusedClusterKey] = useState<string | null>(
    null,
  )
  const listHeading = useRef<HTMLHeadingElement>(null)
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
  const clusters = useMemo<SightingCluster[]>(
    () => (data ?? previousData)?.sightingClusters ?? [],
    [data, previousData],
  )
  const total = clusters.reduce((sum, cluster) => sum + cluster.count, 0)
  const preview = useSightingPreview(map, clusters)
  const { previewed } = preview

  // Zooming in only helps while it can split the group. Past that, a list
  // of its sightings is the only way to reach them.
  const splits = (cluster: SightingCluster) =>
    !cluster.exact && (viewport?.zoom ?? 0) < (map?.getMaxZoom() ?? 18)

  /**
   * What pressing a group does, on the map or in the list under it. From the
   * list focus moves to its heading when the map zooms, since the buttons
   * are replaced by the next groups and focus would be lost.
   */
  function activate(cluster: SightingCluster, fromList = false) {
    if (cluster.count === 1) {
      navigate(`/sightings/${cluster.sightingId}`, {
        state: { fromSearch: location.search },
      })
    } else if (!map || !splits(cluster)) {
      onShowArea(areaAround(cluster))
    } else {
      map.setView(
        [cluster.latitude, cluster.longitude],
        Math.min(map.getZoom() + ZOOM_STEP, map.getMaxZoom()),
      )
      if (fromList) listHeading.current?.focus()
    }
  }

  // Highlights a group while the mouse is on its circle.
  const hover = (cluster: SightingCluster) => (hovered: boolean) =>
    setHoveredClusterKey(hovered ? clusterKey(cluster) : null)

  const actionOf = (cluster: SightingCluster) =>
    cluster.count === 1
      ? 'Open sighting'
      : splits(cluster)
        ? 'Zoom in'
        : 'Show list'

  const zoom = viewport?.zoom ?? initialView?.zoom ?? START_VIEW.zoom
  const highlightedKey =
    focusedClusterKey ??
    hoveredClusterKey ??
    (previewed ? clusterKey(previewed) : null)
  // The other groups fade only while the highlighted one is on the map.
  const highlighting = clusters.some(
    (cluster) => clusterKey(cluster) === highlightedKey,
  )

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
        {/* An h2, since the map is only shown on the front page, under the
            splash heading, which is the page's h1. */}
        <h2 id="results-heading">Sightings</h2>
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

      <div
        className="cluster-map"
        aria-busy={loading}
        data-highlighting={highlighting}
      >
        <MapContainer
          ref={setMap}
          {...startOf(initialView, initialArea)}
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
          {/* One host for every map and the list thumbnails, so a tile is
              downloaded and cached once. OpenStreetMap also asks clients not
              to use the old a., b. and c. subdomains. */}
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
            noWrap
          />
          <MapLabel label="Map of sightings, grouped by area. Press the List button to read them." />
          <FitWorld world={WORLD} />
          <CtrlScrollZoom />
          <KeyboardZoom />
          <ViewportWatcher onChange={setViewport} />
          <ViewReporter onChange={onViewChange} />
          {clusters.map((cluster) => (
            <ClusterMarker
              key={clusterKey(cluster)}
              cluster={cluster}
              highlighted={clusterKey(cluster) === highlightedKey}
              stacked={cluster.count > 1 && !splits(cluster)}
              // A single sighting has its preview, which names the place.
              tag={
                clusterKey(cluster) === highlightedKey && cluster.count > 1
                  ? formatClusterPlace(cluster, zoom)
                  : undefined
              }
              onActivate={() =>
                preview.pressMarker(cluster, () => activate(cluster))
              }
              onPointerEnter={() =>
                preview.enterMarker(cluster, hover(cluster))
              }
              onPointerLeave={() =>
                preview.leaveMarker(cluster, hover(cluster))
              }
            />
          ))}
        </MapContainer>
        {map && previewed && (
          <SightingPreview
            // A new card for each sighting, so its wait before fetching
            // starts again.
            key={previewed.sightingId}
            map={map}
            cluster={previewed}
            place={formatClusterPlace(previewed, Infinity)}
            fromSearch={location.search}
            {...preview.cardHandlers}
          />
        )}
      </div>

      <ClusterList
        clusters={clusters}
        zoom={zoom}
        highlightedKey={highlightedKey}
        headingRef={listHeading}
        actionOf={actionOf}
        onActivate={(cluster) => activate(cluster, true)}
        onHover={setHoveredClusterKey}
        onFocusChange={setFocusedClusterKey}
        previewHandlers={preview.listHandlers}
      />
    </section>
  )
}

export default SightingClusterMap
