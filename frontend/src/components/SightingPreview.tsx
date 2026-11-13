import { useApolloClient, useQuery } from '@apollo/client/react'
import type L from 'leaflet'
import { useEffect, useLayoutEffect, useState } from 'react'
import { Link } from 'react-router'
import {
  SIGHTING_PREVIEW_QUERY,
  type SightingCluster,
} from '../graphql/queries'
import {
  formatDate,
  formatLocation,
  formatShape,
} from '../utils/format-sighting'
import './SightingPreview.css'

// Room the card needs above the dot. Closer to the top of the map than this,
// it opens below the dot instead, so it is not cut off.
const ROOM_ABOVE = 190
// The card's widest, and the space kept between it and the map's edges.
const CARD_WIDTH = 260
const EDGE = 8
// How long the card must stay open before its details are fetched.
const FETCH_DELAY_MS = 120

interface Position {
  x: number
  y: number
  width: number
}

/** Where the sighting is in the map's box, kept up to date as the map moves. */
function usePositionOnMap(map: L.Map, cluster: SightingCluster) {
  const [position, setPosition] = useState<Position | null>(null)

  // Before the browser paints, so the card shows in the first frame.
  useLayoutEffect(() => {
    const update = () => {
      const point = map.latLngToContainerPoint([
        cluster.latitude,
        cluster.longitude,
      ])
      setPosition({ x: point.x, y: point.y, width: map.getSize().x })
    }
    update()
    map.on('move zoom viewreset resize', update)
    return () => {
      map.off('move zoom viewreset resize', update)
    }
  }, [map, cluster.latitude, cluster.longitude])

  return position
}

interface SightingPreviewProps {
  map: L.Map
  /** A group of one, whose `sightingId` is the sighting. */
  cluster: SightingCluster
  /** The group's place, shown until the sighting's own has loaded. */
  place: string
  /** Where the link returns to, like the list's links. */
  fromSearch: string
  onPointerEnter: () => void
  /** Gets the pointer's type, since only a mouse closes the card by leaving. */
  onPointerLeave: (pointerType: string) => void
}

/**
 * A small card over the map for one sighting: its place, date, shape and
 * the first line of its description. The card is a link, so pressing it
 * opens the sighting, as pressing the dot does with a mouse.
 *
 * It sits beside Leaflet's own elements, not inside them, since Leaflet
 * stops clicks on its popups from reaching React, and the link would then
 * load the whole app again instead of moving within it.
 */
function SightingPreview({
  map,
  cluster,
  place,
  fromSearch,
  onPointerEnter,
  onPointerLeave,
}: SightingPreviewProps) {
  const position = usePositionOnMap(map, cluster)
  // The card opens at once with the place the map already has. The details
  // are only asked for once it has stayed open for a moment, so a pointer
  // passing over the map fetches nothing. One that is in the cache, from an
  // earlier preview or the sighting's page, is shown straight away.
  const client = useApolloClient()
  const variables = { id: cluster.sightingId }
  const cached = client.readQuery({ query: SIGHTING_PREVIEW_QUERY, variables })
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setWaited(true), FETCH_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [])
  const { data, loading } = useQuery(SIGHTING_PREVIEW_QUERY, {
    variables,
    skip: !waited && !cached,
  })
  const sighting = data?.sighting ?? cached?.sighting

  if (!position) return null

  const half = Math.min(CARD_WIDTH, position.width - 2 * EDGE) / 2
  const x = Math.min(
    Math.max(position.x, half + EDGE),
    position.width - half - EDGE,
  )
  const above = position.y > ROOM_ABOVE
  const firstLine = sighting?.comments?.split(/\r?\n/)[0]?.trim()

  return (
    <Link
      className="sighting-preview"
      data-side={above ? 'above' : 'below'}
      to={`/sightings/${cluster.sightingId}`}
      state={{ fromSearch }}
      style={{
        left: x,
        ...(above
          ? { bottom: `calc(100% - ${position.y}px + 20px)` }
          : { top: position.y + 20 }),
      }}
      onPointerEnter={onPointerEnter}
      onPointerLeave={(event) => onPointerLeave(event.pointerType)}
    >
      <span className="sighting-preview__place">
        {sighting ? formatLocation(sighting) : place}
      </span>
      {/* The same element whatever it says. A tap that lands while the
          details arrive would otherwise start on one element and end on its
          replacement, and the browser sends no click for it. */}
      <span className="sighting-preview__meta">
        {sighting
          ? `${formatDate(sighting.datetime)} · ${formatShape(sighting.shape)}`
          : loading || !waited
            ? 'Loading…'
            : // An error, or no sighting with that id.
              'Could not load the details.'}
      </span>
      {firstLine && (
        <span className="sighting-preview__comment">{firstLine}</span>
      )}
      <span className="sighting-preview__action">Open sighting</span>
    </Link>
  )
}

export default SightingPreview
