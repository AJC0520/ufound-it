import L from 'leaflet'
import type { MapBounds, SightingCluster } from '../graphql/queries'

export const formatCount = (count: number) =>
  count >= 1000
    ? `${(count / 1000).toFixed(count >= 10_000 ? 0 : 1).replace('.0', '')}k`
    : String(count)

// Leaflet puts the icon's html straight into the page, and place names come
// from user reports.
export const escapeHtml = (text: string) =>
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
export function clusterIcon({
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

export function clusterKey(cluster: SightingCluster) {
  return `${cluster.latitude},${cluster.longitude},${cluster.count}`
}

// About 55 m, more than the cell at the deepest zoom (38 m), so the area
// holds every sighting of the group that was pressed.
const AREA_PADDING = 0.0005

export function areaAround({
  latitude,
  longitude,
}: SightingCluster): MapBounds {
  const round = (value: number) => Math.round(value * 1e5) / 1e5
  return {
    south: round(latitude - AREA_PADDING),
    west: round(longitude - AREA_PADDING),
    north: round(latitude + AREA_PADDING),
    east: round(longitude + AREA_PADDING),
  }
}
