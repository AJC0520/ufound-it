import { useMemo, type Ref } from 'react'
import type { SightingCluster } from '../graphql/queries'
import type { PreviewListHandlers } from '../hooks/use-sighting-preview'
import { clusterKey } from '../utils/cluster-icon'
import { formatClusterPlace } from '../utils/format-cluster-place'

// How many of the largest groups the list under the map has.
const LARGEST_GROUPS = 8

interface ClusterListProps {
  /** Every group on the map. The list shows the largest of them. */
  clusters: SightingCluster[]
  /** The zoom of the map, which decides how precisely places are named. */
  zoom: number
  /** The group whose button and circle are highlighted, by clusterKey. */
  highlightedKey: string | null
  /** The list's heading, which the map moves focus to when it zooms. */
  headingRef: Ref<HTMLHeadingElement>
  /** What pressing the group does, in words. */
  actionOf: (cluster: SightingCluster) => string
  onActivate: (cluster: SightingCluster) => void
  /** The hovered group, by clusterKey, or null when the pointer leaves. */
  onHover: (key: string | null) => void
  /** The focused group, by clusterKey, or null when focus leaves. */
  onFocusChange: (key: string | null) => void
  /** Opens and closes the preview of a single sighting. */
  previewHandlers: PreviewListHandlers
}

/**
 * The key to the circles, and the largest groups in view as buttons, under
 * the map.
 */
function ClusterList({
  clusters,
  zoom,
  highlightedKey,
  headingRef,
  actionOf,
  onActivate,
  onHover,
  onFocusChange,
  previewHandlers,
}: ClusterListProps) {
  const largest = useMemo(
    () =>
      [...clusters]
        .sort((first, second) => second.count - first.count)
        .slice(0, LARGEST_GROUPS),
    [clusters],
  )

  return (
    <>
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
          <h2 id="cluster-list-heading" ref={headingRef} tabIndex={-1}>
            Largest groups in view
          </h2>
          <ul>
            {largest.map((cluster) => (
              <li key={clusterKey(cluster)}>
                <button
                  type="button"
                  data-highlighted={clusterKey(cluster) === highlightedKey}
                  onClick={() => onActivate(cluster)}
                  onPointerEnter={() => {
                    onHover(clusterKey(cluster))
                    previewHandlers(cluster).onPointerEnter?.()
                  }}
                  onPointerLeave={() => {
                    onHover(null)
                    previewHandlers(cluster).onPointerLeave?.()
                  }}
                  onFocus={() => {
                    onFocusChange(clusterKey(cluster))
                    previewHandlers(cluster).onFocus?.()
                  }}
                  onBlur={() => {
                    onFocusChange(null)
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
    </>
  )
}

export default ClusterList
