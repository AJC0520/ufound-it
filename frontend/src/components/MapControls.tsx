import type L from 'leaflet'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { useMap, useMapEvents } from 'react-leaflet'
import type { SightingClustersVariables } from '../graphql/queries'
import type { MapView } from '../hooks/use-sighting-search'
import './MapControls.css'

export interface Viewport {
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
export function FitWorld({ world }: { world: L.LatLngBoundsLiteral }) {
  const map = useMap()
  const fit = useCallback(() => {
    const minZoom = map.getBoundsZoom(world, true)
    map.setMinZoom(minZoom)
    if (map.getZoom() < minZoom) map.setZoom(minZoom, { animate: false })
  }, [map, world])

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
export function CtrlScrollZoom() {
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
    <div className="map-scroll-hint" aria-hidden="true" data-shown={hint}>
      Hold {isMac ? '⌘' : 'Ctrl'} and scroll to zoom the map
    </div>
  )
}

const ZOOM_KEYS: Record<string, number> = { '+': 1, '=': 1, '-': -1, _: -1 }

/**
 * Keyboard use of the zoom, on top of what Leaflet does.
 *
 * + and - zoom while the map has focus. Leaflet has these keys too, but it
 * goes by key code, which differs between keyboard layouts and browsers,
 * so on some (such as Norwegian in Chrome) they did nothing. This reads
 * the character instead, and stops the event so Leaflet doesn't zoom
 * twice where its codes do match.
 *
 * The zoom buttons keep focus when pressed with Enter or Space. Leaflet
 * moves focus to the map after every click that has screen coordinates,
 * meant for mouse clicks only, but Chrome gives keyboard clicks
 * coordinates too, so a keyboard user had to Tab back after each press.
 */
export function KeyboardZoom() {
  const map = useMap()

  useEffect(() => {
    const container = map.getContainer()
    const onKeyDown = (event: KeyboardEvent) => {
      // Only the map itself, not a button or link inside it.
      if (event.target !== container) return
      if (event.altKey || event.ctrlKey || event.metaKey) return
      const step = ZOOM_KEYS[event.key]
      if (!step) return
      event.preventDefault()
      event.stopPropagation()
      // setZoom keeps within the map's minimum and maximum zoom.
      map.setZoom(map.getZoom() + step)
    }

    // Leaflet's own click listeners on the buttons run first, as they were
    // added first, so focus is put back after Leaflet has moved it.
    const buttons = Array.from(
      map.zoomControl?.getContainer()?.querySelectorAll('a') ?? [],
    )
    const keepFocus = (event: MouseEvent) => {
      // A click from Enter or Space has no click count.
      if (event.detail === 0 && event.currentTarget instanceof HTMLElement) {
        event.currentTarget.focus()
      }
    }

    container.addEventListener('keydown', onKeyDown)
    buttons.forEach((button) => button.addEventListener('click', keepFocus))
    return () => {
      container.removeEventListener('keydown', onKeyDown)
      buttons.forEach((button) =>
        button.removeEventListener('click', keepFocus),
      )
    }
  }, [map])

  return null
}

/** Tells the page which part of the world is showing, now and after moves. */
export function ViewportWatcher({
  onChange,
}: {
  onChange: (v: Viewport) => void
}) {
  const map = useMap()
  useEffect(() => onChange(readViewport(map)), [map, onChange])
  useMapEvents({ moveend: () => onChange(readViewport(map)) })
  return null
}

/**
 * Reports where the map is after every move, so it can be put back. Through
 * a ref, as the page makes a new callback on every render, and that render
 * follows each move.
 */
export function ViewReporter({
  onChange,
}: {
  onChange?: (view: MapView | null) => void
}) {
  const map = useMap()
  const viewChange = useRef(onChange)
  useLayoutEffect(() => {
    viewChange.current = onChange
  })
  useEffect(() => {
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
  return null
}
