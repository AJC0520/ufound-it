// OpenStreetMap draws the whole world in advance as small 256 x 256 pixel
// pictures called tiles, and serves each one at a fixed address made of
// three numbers: zoom/x/y. At zoom 0 the world is one tile. Each zoom level
// splits every tile in four, so zoom z is a grid of 2^z x 2^z tiles.
// https://operations.osmfoundation.org/policies/tiles/
const TILE_SERVER = 'https://tile.openstreetmap.org'
const TILE_SIZE = 256

// The map stops at about this latitude, where Web Mercator would reach
// infinity. Positions beyond it, near the poles, are put on the last tile.
const MAX_LATITUDE = 85.0511287798

export interface PlacedTile {
  /** The address of the tile picture. */
  url: string
  /** Where the tile's left edge is, in pixels from the window's left edge. */
  left: number
  /** The same, from the top. */
  top: number
}

/**
 * Finds the tiles that make up a window of `width` x `height` pixels with the
 * position exactly in its centre, and where each tile goes in the window.
 * The window is a piece of the tile grid, so it is cut from four tiles at
 * most while it is no bigger than one tile, and from fewer when the position
 * happens to be in the middle of one. The smaller the window, the fewer
 * tiles: 128 x 128 needs 2.25 on average, 240 x 180 needs 3.3 and 256 x 256
 * needs 4.
 *
 * This is the standard Web Mercator formula that every web map uses. No tile
 * is drawn or fetched here, only the addresses worked out.
 */
export function tilesAround(
  latitude: number,
  longitude: number,
  zoom: number,
  width: number,
  height: number = width,
): PlacedTile[] {
  const columns = 2 ** zoom
  const latitudeRadians =
    (Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, latitude)) * Math.PI) / 180

  // The position on the whole map, in pixels from its top left corner.
  const x = ((longitude + 180) / 360) * columns * TILE_SIZE
  const y =
    ((1 - Math.asinh(Math.tan(latitudeRadians)) / Math.PI) / 2) *
    columns *
    TILE_SIZE

  // The window's top left corner on the same map, rounded to whole pixels,
  // since tiles placed between pixels show a thin seam where they meet. That
  // moves the position by half a pixel at most. The far edge is taken a hair
  // short, so a window that ends exactly on a tile edge doesn't also fetch
  // the next tile, which would show nothing.
  const windowLeft = Math.round(x - width / 2)
  const windowTop = Math.round(y - height / 2)
  const firstColumn = Math.floor(windowLeft / TILE_SIZE)
  const lastColumn = Math.floor((windowLeft + width - 0.001) / TILE_SIZE)
  const firstRow = Math.floor(windowTop / TILE_SIZE)
  const lastRow = Math.floor((windowTop + height - 0.001) / TILE_SIZE)

  const tiles: PlacedTile[] = []
  for (let row = firstRow; row <= lastRow; row++) {
    // Past the poles there are no tiles, and that part of the window is blank.
    if (row < 0 || row >= columns) continue
    for (let column = firstColumn; column <= lastColumn; column++) {
      // The map repeats sideways, so past the date line it continues from
      // the other side.
      const wrapped = ((column % columns) + columns) % columns
      tiles.push({
        url: `${TILE_SERVER}/${zoom}/${wrapped}/${row}.png`,
        left: column * TILE_SIZE - windowLeft,
        top: row * TILE_SIZE - windowTop,
      })
    }
  }
  return tiles
}

/**
 * Whether the user has asked the browser to use less data. Not all browsers
 * can tell, in which case this is false.
 */
export function prefersLessData(): boolean {
  const connection = (
    navigator as Navigator & { connection?: { saveData?: boolean } }
  ).connection
  return connection?.saveData === true
}

/**
 * Whether any of the sightings is shown with a map picture, which is when
 * the credit for the tiles is needed.
 */
export function hasMapPictures(sightings: { latitude: number | null }[]) {
  return (
    !prefersLessData() &&
    sightings.some((sighting) => sighting.latitude !== null)
  )
}
