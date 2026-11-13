import { useQuery } from '@apollo/client/react'
import L from 'leaflet'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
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
  type MapBounds,
  type SightingCluster,
  type SightingClustersVariables,
} from '../graphql/queries'
import { useMediaQuery } from '../hooks/use-media-query'
import type { MapView } from '../hooks/use-sighting-search'
import { createRetry } from '../utils/create-retry'
import { formatClusterPlace } from '../utils/format-cluster-place'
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

// Leaflet puts the icon's html straight into the page, and place names come
// from user reports.
const escapeHtml = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (char) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        char
      ]!,
  )

// How much bigger the group of the hovered or focused card is drawn. Leaflet
// places markers with a transform, so the size grows instead of scaling.
const HIGHLIGHT_SCALE = 1.15

// The size grows with the logarithm of the count, since the largest groups
// are thousands of times bigger than the smallest. The range is narrow, so
// the biggest ones don't cover their neighbours.
// A highlighted group can also get a tag with its place, so it is clear which
// card it belongs to. The card already says it to screen readers.
// A group that zooming in can't split is drawn as a stack, so it differs
// from the others by shape, not by colour alone.
function clusterIcon({
  count,
  highlighted = false,
  stacked = false,
  tag,
}: {
  count: number
  highlighted?: boolean
  stacked?: boolean
  tag?: string
}) {
  const size = Math.round(
    (24 + 4 * Math.log10(count)) * (highlighted ? HIGHLIGHT_SCALE : 1),
  )
  const label = count === 1 ? '' : formatCount(count)
  return L.divIcon({
    className: [
      'cluster-marker',
      count === 1 && 'cluster-marker--single',
      stacked && 'cluster-marker--stack',
      highlighted && 'cluster-marker--highlighted',
    ]
      .filter(Boolean)
      .join(' '),
    html:
      tag !== undefined
        ? `${label}<span class="cluster-marker__tag" aria-hidden="true">${escapeHtml(
            `${tag} · ${formatCount(count)}`,
          )}</span>`
        : label,
    iconSize: [size, size],
  })
}

function clusterKey(cluster: SightingCluster) {
  return `${cluster.latitude},${cluster.longitude},${cluster.count}`
}

// About 55 m, more than the cell at the deepest zoom (38 m), so the area
// holds every sighting of the group that was pressed.
const AREA_PADDING = 0.0005

function areaAround({ latitude, longitude }: SightingCluster): MapBounds {
  const round = (value: number) => Math.round(value * 1e5) / 1e5
  return {
    south: round(latitude - AREA_PADDING),
    west: round(longitude - AREA_PADDING),
    north: round(latitude + AREA_PADDING),
    east: round(longitude + AREA_PADDING),
  }
}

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

// How many of the largest groups the list under the map has.
const LARGEST_GROUPS = 8

// The preview opens as soon as the pointer is on a sighting, and waits with
// fetching on its own (see SightingPreview). It closes a little after the
// pointer leaves, so there is time to move onto the card.
const PREVIEW_CLOSE_MS = 250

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
  // The single sighting whose preview is open, see SightingPreview.
  const [preview, setPreview] = useState<SightingCluster | null>(null)
  const previewTimer = useRef<number>(undefined)
  // How the map was last pressed. A touch has no hover, so its first tap on
  // a sighting opens the preview, and the card opens the sighting.
  const lastPointer = useRef('mouse')
  // Whether the pointer is on the preview card, see schedulePreview.
  const onCard = useRef(false)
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
  const largest = useMemo(
    () =>
      [...clusters]
        .sort((first, second) => second.count - first.count)
        .slice(0, LARGEST_GROUPS),
    [clusters],
  )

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

  /**
   * Opens the preview of a single sighting, or closes it with null. A delayed
   * close is skipped while the pointer is on the card: moving quickly from
   * the dot straight onto it, the card's pointerenter comes before the dot's
   * mouseout, which would otherwise close the card under the pointer.
   */
  function schedulePreview(cluster: SightingCluster | null, delay = 0) {
    window.clearTimeout(previewTimer.current)
    if (delay === 0) {
      if (!cluster) onCard.current = false
      setPreview(cluster)
    } else {
      previewTimer.current = window.setTimeout(() => {
        if (!cluster && onCard.current) return
        setPreview(cluster)
      }, delay)
    }
  }
  const enterCard = () => {
    onCard.current = true
    window.clearTimeout(previewTimer.current)
  }
  // Leaving closes the card only for a mouse. A finger also "leaves" when
  // it is lifted, and on a touch screen the card closes when the map is
  // tapped instead.
  const leaveCard = (pointerType: string) => {
    onCard.current = false
    if (pointerType === 'mouse') schedulePreview(null, PREVIEW_CLOSE_MS)
  }

  useEffect(() => () => window.clearTimeout(previewTimer.current), [])

  // Pressing the map anywhere else closes the preview, as tapping beside
  // it on a touch screen is the only way to.
  useEffect(() => {
    if (!map) return
    const container = map.getContainer()
    const remember = (event: PointerEvent) => {
      lastPointer.current = event.pointerType
    }
    const close = () => {
      window.clearTimeout(previewTimer.current)
      onCard.current = false
      setPreview(null)
    }
    // pointerover too, so a mouse is noticed as soon as it moves onto a dot,
    // also after the screen was last touched.
    for (const type of ['pointerdown', 'pointerover'] as const) {
      container.addEventListener(type, remember, { capture: true })
    }
    map.on('click', close)
    return () => {
      for (const type of ['pointerdown', 'pointerover'] as const) {
        container.removeEventListener(type, remember, { capture: true })
      }
      map.off('click', close)
    }
  }, [map])

  // The preview is only shown while its sighting is still on the map, so a
  // zoom or a new filter that removes it closes it too.
  const previewed =
    preview &&
    clusters.find(
      (cluster) =>
        cluster.count === 1 && cluster.sightingId === preview.sightingId,
    )

  // A card that goes away under the pointer sends no pointerleave.
  useEffect(() => {
    if (!previewed) onCard.current = false
  }, [previewed])

  function pressMarker(cluster: SightingCluster) {
    const previewing = previewed?.sightingId === cluster.sightingId
    if (cluster.count === 1 && lastPointer.current !== 'mouse' && !previewing) {
      schedulePreview(cluster)
    } else {
      activate(cluster)
    }
  }

  // Reports where the map is after every move. Through a ref, as the page
  // makes a new callback on every render, and that render follows each move.
  const viewChange = useRef(onViewChange)
  useLayoutEffect(() => {
    viewChange.current = onViewChange
  })
  useEffect(() => {
    if (!map) return
    // Zoomed all the way out the whole world shows, which is where the map
    // starts anyway, so there is no view to keep.
    const report = () => {
      const { lat, lng } = map.getCenter()
      const zoom = map.getZoom()
      viewChange.current?.(
        zoom <= map.getMinZoom() ? null : { center: [lat, lng], zoom },
      )
    }
    map.on('moveend', report)
    return () => {
      map.off('moveend', report)
    }
  }, [map])

  // A single sighting in the list shows the same preview, so it works with
  // the keyboard as well. Groups only get the highlight.
  const previewHandlers = (cluster: SightingCluster) =>
    cluster.count === 1
      ? {
          onPointerEnter: () => schedulePreview(cluster),
          onPointerLeave: () => schedulePreview(null, PREVIEW_CLOSE_MS),
          onFocus: () => schedulePreview(cluster),
          onBlur: () => schedulePreview(null),
        }
      : {}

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
          <FitWorld />
          <CtrlScrollZoom />
          <ViewportWatcher onChange={setViewport} />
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
              onActivate={() => pressMarker(cluster)}
              // A single sighting opens its preview, a group gets the same
              // highlight as when its card in the list is hovered.
              //
              // Only for a mouse. A tap also sends a hover first, which
              // would open the preview, so the tap would then open the
              // sighting. A tap opens the preview in pressMarker instead.
              onPointerEnter={() => {
                if (lastPointer.current !== 'mouse') return
                if (cluster.count === 1) schedulePreview(cluster)
                else setHoveredClusterKey(clusterKey(cluster))
              }}
              // Also only for a mouse. A tap swaps in the highlighted icon,
              // and the browser then sends a mouseout from the old one,
              // which would close the card the tap just opened.
              onPointerLeave={() => {
                if (lastPointer.current !== 'mouse') return
                if (cluster.count === 1) {
                  schedulePreview(null, PREVIEW_CLOSE_MS)
                } else {
                  setHoveredClusterKey(null)
                }
              }}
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
            onPointerEnter={enterCard}
            onPointerLeave={leaveCard}
          />
        )}
      </div>

      {/* What the three kinds of circle do, in words, so pressing a stack
          and landing in a list is no surprise. */}
      <ul className="cluster-legend" aria-label="Map key">
        <li>
          <span className="cluster-legend__icon" aria-hidden="true">
            12
          </span>
          Group: press to zoom in
        </li>
        <li>
          <span
            className="cluster-legend__icon cluster-legend__icon--stack"
            aria-hidden="true"
          >
            3
          </span>
          Same place: press to see a list
        </li>
        <li>
          <span
            className="cluster-legend__icon cluster-legend__icon--single"
            aria-hidden="true"
          />
          One sighting
        </li>
      </ul>

      {/* The circles are not tab stops, so this does the same for the
          keyboard and screen readers: the groups that matter most, as
          buttons. Choosing one drills down, until the sightings are shown. */}
      {largest.length > 0 && (
        <section
          className="cluster-list"
          aria-labelledby="cluster-list-heading"
        >
          <h2 id="cluster-list-heading" ref={listHeading} tabIndex={-1}>
            Largest groups in view
          </h2>
          <ul>
            {largest.map((cluster) => (
              <li key={clusterKey(cluster)}>
                <button
                  type="button"
                  data-highlighted={clusterKey(cluster) === highlightedKey}
                  onClick={() => activate(cluster, true)}
                  onPointerEnter={() => {
                    setHoveredClusterKey(clusterKey(cluster))
                    previewHandlers(cluster).onPointerEnter?.()
                  }}
                  onPointerLeave={() => {
                    setHoveredClusterKey(null)
                    previewHandlers(cluster).onPointerLeave?.()
                  }}
                  onFocus={() => {
                    setFocusedClusterKey(clusterKey(cluster))
                    previewHandlers(cluster).onFocus?.()
                  }}
                  onBlur={() => {
                    setFocusedClusterKey(null)
                    previewHandlers(cluster).onBlur?.()
                  }}
                >
                  <span className="cluster-list__summary">
                    <span className="cluster-list__dot" aria-hidden="true" />
                    <span className="cluster-list__position">
                      {formatClusterPlace(cluster, zoom)}
                    </span>{' '}
                    · <strong>{cluster.count.toLocaleString('en')}</strong>{' '}
                    {cluster.count === 1 ? 'sighting' : 'sightings'}
                  </span>
                  <span className="cluster-list__action">
                    {actionOf(cluster)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  )
}

function ClusterMarker({
  cluster,
  highlighted,
  stacked,
  tag,
  onActivate,
  onPointerEnter,
  onPointerLeave,
}: {
  cluster: SightingCluster
  highlighted: boolean
  /** Zooming in can't split the group, so pressing it opens a list. */
  stacked: boolean
  /** The place shown above the group while its card is hovered or focused. */
  tag?: string
  onActivate: () => void
  onPointerEnter?: () => void
  onPointerLeave?: () => void
}) {
  // A new icon makes Leaflet replace the marker's element, so it is only
  // made again when the count, the look or the highlight changes.
  const icon = useMemo(
    () => clusterIcon({ count: cluster.count, highlighted, stacked, tag }),
    [cluster.count, highlighted, stacked, tag],
  )

  return (
    <Marker
      position={[cluster.latitude, cluster.longitude]}
      icon={icon}
      keyboard={false}
      eventHandlers={{
        click: onActivate,
        ...(onPointerEnter && { mouseover: onPointerEnter }),
        ...(onPointerLeave && { mouseout: onPointerLeave }),
      }}
    />
  )
}

export default SightingClusterMap
