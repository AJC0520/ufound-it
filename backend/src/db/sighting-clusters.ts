import { GraphQLError } from 'graphql'
import type { RowDataPacket } from 'mysql2/promise'
import { pool } from './pool.ts'
import { searchSql } from './search-words.ts'
import {
  buildFilters,
  filterJoins,
  toWhere,
  type SightingsArgs,
} from './sighting-sql.ts'

export interface ClustersArgs {
  search?: string | null
  filter?: SightingsArgs['filter']
  zoom: number
  bounds?: {
    south: number
    west: number
    north: number
    east: number
  } | null
}

// A viewport holds a few hundred 64 px cells at most, so this is never
// reached by a map that is zoomed the way the client asks. It only stops a
// request for the whole world at the deepest zoom from returning every row.
const CLUSTER_LIMIT = 1000
const MAX_ZOOM = 18

// Grouping reads every matching row, about 0.5 s for the whole world on the
// VM. The map's first view is the same for every visitor, and the bounds are
// rounded by the client, so answers are reused for a while. When the cache is full
// it is emptied, which is simpler than choosing what to drop, and it only
// costs the next few requests a trip to the database.
const CLUSTER_TTL_MS = 10 * 60 * 1000
const CLUSTER_CACHE_SIZE = 500
type Clusters = Awaited<ReturnType<typeof queryClusters>>
const clusterCache = new Map<string, { at: number; value: Clusters }>()

/** Forgets the kept answers. For tests, and when a sighting is saved or deleted. */
export function clearClusterCache() {
  clusterCache.clear()
}

/**
 * Sightings with a position, grouped into grid cells that are 64 px wide at
 * the given Leaflet zoom level (360 degrees is 256 * 2^zoom px wide), so
 * the map gets the same number of markers at every zoom. Search and filters
 * work like in `findSightings`, and the grouping is done by the database so
 * the client never downloads individual sightings it cannot tell apart.
 */
export async function findSightingClusters(rawArgs: ClustersArgs) {
  validateClusterArgs(rawArgs)
  const args = {
    ...rawArgs,
    bounds:
      rawArgs.bounds && alignToCells(rawArgs.bounds, cellSize(rawArgs.zoom)),
  }
  const key = JSON.stringify([
    args.search?.trim() || null,
    args.filter ?? null,
    args.zoom,
    args.bounds ?? null,
  ])
  const cached = clusterCache.get(key)
  if (cached && Date.now() - cached.at < CLUSTER_TTL_MS) return cached.value

  const value = await queryClusters(args)
  if (clusterCache.size >= CLUSTER_CACHE_SIZE) clusterCache.clear()
  clusterCache.set(key, { at: Date.now(), value })
  return value
}

// A cell is 64 px wide at the zoom level: 360 degrees are 256 * 2^zoom px.
const cellSize = (zoom: number) => 360 / 2 ** (Math.min(zoom, MAX_ZOOM) + 2)

/**
 * Widens the bounds to whole cells. A cell is grouped as a whole, so one
 * that is only partly on screen would be counted as a part and its marker
 * would jump when the map moves. It also keeps a map that is zoomed far in,
 * where the screen is smaller than the client's rounding, from asking for
 * an area that is too thin to hold any sighting.
 */
function alignToCells(
  bounds: NonNullable<ClustersArgs['bounds']>,
  size: number,
) {
  return {
    south: Math.max(Math.floor(bounds.south / size) * size, -90),
    west: Math.max(Math.floor(bounds.west / size) * size, -180),
    north: Math.min(Math.ceil(bounds.north / size) * size, 90),
    east: Math.min(Math.ceil(bounds.east / size) * size, 180),
  }
}

function validateClusterArgs(args: ClustersArgs) {
  if (!Number.isInteger(args.zoom) || args.zoom < 0) {
    throw new GraphQLError('zoom must be a whole number of 0 or more.', {
      extensions: { code: 'BAD_USER_INPUT' },
    })
  }
  if (
    args.bounds &&
    Object.values(args.bounds).some((value) => !Number.isFinite(value))
  ) {
    throw new GraphQLError('bounds must be finite numbers.', {
      extensions: { code: 'BAD_USER_INPUT' },
    })
  }
}

async function queryClusters(args: ClustersArgs) {
  const size = cellSize(args.zoom)

  const search = await searchSql(args.search)
  const filters = buildFilters(args)
  // Sightings without a position cannot be shown on a map.
  const conditions = [
    's.LATITUDE IS NOT NULL',
    's.LONGITUDE IS NOT NULL',
    ...filters.conditions,
  ]
  const params = [...filters.params]

  const { bounds } = args
  if (bounds) {
    conditions.push('s.LATITUDE BETWEEN ? AND ?', 's.LONGITUDE BETWEEN ? AND ?')
    params.push(bounds.south, bounds.north, bounds.west, bounds.east)
  }

  // A group is named after the place with the most sightings in the country
  // most of its sightings are in, such as Chicago rather than a small town
  // next to it. Country first, since a big city across a border can have
  // more sightings than any one town, while most of the group is spread
  // over towns on this side: Minnesota was named Winnipeg without it.
  // Choosing the state the same way would only change US names at zoom 4-5,
  // and cost another 0.4 s. Finding the sighting nearest the group's centre,
  // as before, meant sorting every matching sighting, and took a zoomed-out
  // view from 0.24 s to 4.2 s (#318). Sightings without a place only name a
  // group that has nothing else.
  //
  // The sightings are read once, into one row per place in each cell. The
  // groups are added up from those rows, which are far fewer than the
  // sightings, and so is the place each group is named after.
  const [rows] = await pool.query<RowDataPacket[]>(
    `WITH places AS (
       SELECT FLOOR(s.LATITUDE / ?) AS cellLatitude,
              FLOOR(s.LONGITUDE / ?) AS cellLongitude,
              s.LOCATION_ID AS locationId,
              COUNT(*) AS count,
              SUM(s.LATITUDE) AS latitudeSum,
              SUM(s.LONGITUDE) AS longitudeSum,
              MIN(s.UFO_SIGHTING_ID) AS sightingId,
              MIN(s.LATITUDE) AS minLatitude,
              MAX(s.LATITUDE) AS maxLatitude,
              MIN(s.LONGITUDE) AS minLongitude,
              MAX(s.LONGITUDE) AS maxLongitude
       FROM UFO_SIGHTINGS s ${search?.join.sql ?? ''} ${filterJoins(filters)}
       ${toWhere(conditions)}
       GROUP BY cellLatitude, cellLongitude, locationId
     ),
     clusters AS (
       SELECT cellLatitude, cellLongitude,
              SUM(count) AS count,
              SUM(latitudeSum) / SUM(count) AS latitude,
              SUM(longitudeSum) / SUM(count) AS longitude,
              MIN(sightingId) AS sightingId,
              (MIN(minLatitude) = MAX(maxLatitude)
                AND MIN(minLongitude) = MAX(maxLongitude)) AS exact
       FROM places
       GROUP BY cellLatitude, cellLongitude
       LIMIT ?
     ),
     placeTotals AS (
       SELECT p.cellLatitude, p.cellLongitude, p.locationId, p.count,
              SUM(p.count) OVER (
                PARTITION BY p.cellLatitude, p.cellLongitude, pl.COUNTRY
              ) AS countryCount
       FROM places p
       LEFT JOIN LOCATIONS pl ON pl.LOCATION_ID = p.locationId
     ),
     rankedPlaces AS (
       SELECT cellLatitude, cellLongitude, locationId,
              ROW_NUMBER() OVER (
                PARTITION BY cellLatitude, cellLongitude
                ORDER BY locationId IS NULL, countryCount DESC, count DESC,
                         locationId
              ) AS placeRank
       FROM placeTotals
     )
     SELECT c.count, c.latitude, c.longitude, c.sightingId, c.exact,
            NULLIF(l.CITY, '') AS city, l.STATE AS state, l.COUNTRY AS country
     FROM clusters c
     JOIN rankedPlaces p
       ON p.cellLatitude = c.cellLatitude
      AND p.cellLongitude = c.cellLongitude
      AND p.placeRank = 1
     LEFT JOIN LOCATIONS l ON l.LOCATION_ID = p.locationId`,
    [size, size, ...(search?.join.params ?? []), ...params, CLUSTER_LIMIT],
  )

  return rows.map((row) => ({
    count: Number(row.count),
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    sightingId: String(row.sightingId),
    city: row.city === null || row.city === undefined ? null : String(row.city),
    state:
      row.state === null || row.state === undefined ? null : String(row.state),
    country:
      row.country === null || row.country === undefined
        ? null
        : String(row.country),
    // A comparison arrives as 0 or 1.
    exact: Boolean(row.exact),
  }))
}
