import { useMemo } from 'react'
import { Marker } from 'react-leaflet'
import type { SightingCluster } from '../graphql/queries'
import { clusterIcon } from '../utils/cluster-icon'

interface ClusterMarkerProps {
  cluster: SightingCluster
  highlighted: boolean
  /** Zooming in can't split the group, so pressing it opens a list. */
  stacked: boolean
  /** The place shown above the group while its card is hovered or focused. */
  tag?: string
  onActivate: () => void
  onPointerEnter?: () => void
  onPointerLeave?: () => void
}

/** One circle on the cluster map: a group of sightings, or a single one. */
function ClusterMarker({
  cluster,
  highlighted,
  stacked,
  tag,
  onActivate,
  onPointerEnter,
  onPointerLeave,
}: ClusterMarkerProps) {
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

export default ClusterMarker
