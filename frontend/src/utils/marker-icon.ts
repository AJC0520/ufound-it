import L from 'leaflet'
import iconUrl from 'leaflet/dist/images/marker-icon.png'
import iconRetinaUrl from 'leaflet/dist/images/marker-icon-2x.png'
import shadowUrl from 'leaflet/dist/images/marker-shadow.png'

/**
 * The marker both maps use (SightingMap and LocationPicker), so a fix or a
 * new look applies to both. Leaflet's default icon resolves its image paths
 * at runtime, which breaks under Vite's bundling, so the icon is built from
 * imported assets, which Vite gives the right URLs in the build.
 */
export const markerIcon = L.icon({
  iconUrl,
  iconRetinaUrl,
  shadowUrl,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  // Only used by markers with a popup.
  popupAnchor: [1, -34],
  shadowSize: [41, 41],
})
