import markerIcon from 'leaflet/dist/images/marker-icon.png'
import { useInView } from '../hooks/use-in-view'
import type { UfoSighting } from '../types/ufo-sighting'
import { prefersLessData, tilesAround } from '../utils/map-tile'
import './MapThumbnail.css'

// The window the thumbnail shows, which is the size the Leaflet maps in the
// list had. Its size decides how many tiles it is cut from: 3.3 on average
// at 240 x 180, 2.25 at 128 x 128 and 4 at 256 x 256. A low zoom means fewer
// different tiles in the world, so neighbouring sightings share them and
// the browser fetches each once.
const THUMBNAIL_ZOOM = 5
const THUMBNAIL_WIDTH = 240
const THUMBNAIL_HEIGHT = 180

// Starts loading the pictures shortly before their row scrolls into view, so
// they are usually there when the user arrives. The browser's own
// loading="lazy" starts much earlier (over a thousand pixels ahead), which
// would fetch most of a page's tiles at once for someone who only looks at
// the first results.
const PRELOAD_MARGIN = '200px'

/**
 * A small map of where a sighting was, for the result list, with the place
 * in the centre. It is built from the few OpenStreetMap tiles around the
 * position, as plain images laid side by side behind a pin. The pictures
 * are only loaded once the row is about to scroll into view.
 *
 * The detail page has the real, interactive map. This one is a picture and
 * repeats the location in the heading next to it, so it is hidden from
 * screen readers. It shows nothing at all for users who have asked for less
 * data.
 */
function MapThumbnail({ sighting }: { sighting: UfoSighting }) {
  const [ref, inView] = useInView<HTMLDivElement>(PRELOAD_MARGIN)

  if (prefersLessData()) return null

  if (sighting.latitude === null || sighting.longitude === null) {
    return (
      <div className="map-thumbnail map-thumbnail--empty">
        <p>No map location</p>
      </div>
    )
  }

  const tiles = tilesAround(
    sighting.latitude,
    sighting.longitude,
    THUMBNAIL_ZOOM,
    THUMBNAIL_WIDTH,
    THUMBNAIL_HEIGHT,
  )

  return (
    <div ref={ref} className="map-thumbnail" aria-hidden="true">
      {inView && (
        <>
          {/* One wrapper, so the dark mode filter is applied once to the
              whole picture and not to each tile. It is the size of the
              window and sits on the centre of the box, so a smaller box
              (on a narrow screen) cuts off the same amount on every side
              and the pin stays on the position. */}
          <div
            className="map-thumbnail__tiles"
            style={{ width: THUMBNAIL_WIDTH, height: THUMBNAIL_HEIGHT }}
          >
            {tiles.map((tile) => (
              <img
                // At zoom 0 the same tile can be there twice, side by side.
                key={`${tile.url}@${tile.left},${tile.top}`}
                className="map-thumbnail__tile"
                src={tile.url}
                // The size of a tile, so the space is kept before it loads.
                width={256}
                height={256}
                alt=""
                decoding="async"
                draggable={false}
                style={{ left: tile.left, top: tile.top }}
              />
            ))}
          </div>
          <img
            className="map-thumbnail__pin"
            src={markerIcon}
            width={25}
            height={41}
            alt=""
            draggable={false}
          />
        </>
      )}
    </div>
  )
}

export default MapThumbnail
