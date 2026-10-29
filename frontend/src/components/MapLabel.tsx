import { useEffect } from 'react'
import { useMap } from 'react-leaflet'

/**
 * Names the map for screen readers. Leaflet makes the map element itself
 * focusable (for arrow-key panning) but gives it no role or name, and
 * MapContainer does not pass ARIA attributes on to that element.
 */
function MapLabel({ label }: { label: string }) {
  const map = useMap()

  useEffect(() => {
    const container = map.getContainer()
    container.setAttribute('role', 'region')
    container.setAttribute('aria-label', label)
  }, [map, label])

  return null
}

export default MapLabel
