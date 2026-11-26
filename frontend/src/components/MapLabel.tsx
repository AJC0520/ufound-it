import { useEffect } from 'react'
import { useMap } from 'react-leaflet'

/**
 * Names the map for screen readers. Leaflet makes the map element itself
 * focusable (for arrow-key panning) but gives it no role or name, and
 * MapContainer does not pass ARIA attributes on to that element.
 */
function MapLabel({
  label,
  describedBy,
}: {
  label: string
  /** The id of an element that explains how to use the map. */
  describedBy?: string
}) {
  const map = useMap()

  useEffect(() => {
    const container = map.getContainer()
    container.setAttribute('role', 'region')
    container.setAttribute('aria-label', label)
    if (describedBy) container.setAttribute('aria-describedby', describedBy)
    else container.removeAttribute('aria-describedby')
  }, [map, label, describedBy])

  return null
}

export default MapLabel
