import { GraphQLError } from 'graphql'
import type { RowDataPacket } from 'mysql2/promise'
import { pool } from './pool.ts'
import { searchSql } from './search-words.ts'
import {
  JOINS,
  buildFilters,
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

// Grouping reads every matching row, about 0.3 s for the whole dataset. The
// map's first view is the same for every visitor, and the bounds are rounded
// by the client, so answers are reused for a while. When the cache is full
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

  const [rows] = await pool.query<RowDataPacket[]>(
    `WITH matching AS (
       SELECT s.UFO_SIGHTING_ID AS id,
              s.LATITUDE AS latitude,
              s.LONGITUDE AS longitude,
              NULLIF(l.CITY, '') AS city,
              l.STATE AS state,
              l.COUNTRY AS country,
              FLOOR(s.LATITUDE / ?) AS cellLatitude,
              FLOOR(s.LONGITUDE / ?) AS cellLongitude
       FROM UFO_SIGHTINGS s ${search?.join.sql ?? ''} ${JOINS}
       ${toWhere(conditions)}
     ),
     clusters AS (
       SELECT cellLatitude, cellLongitude,
              COUNT(*) AS count,
              AVG(latitude) AS latitude,
              AVG(longitude) AS longitude,
              MIN(id) AS sightingId,
              (MIN(latitude) = MAX(latitude)
                AND MIN(longitude) = MAX(longitude)) AS exact
       FROM matching
       GROUP BY cellLatitude, cellLongitude
       LIMIT ?
     ),
     rankedPins AS (
       SELECT m.cellLatitude, m.cellLongitude, m.city, m.state, m.country,
              ROW_NUMBER() OVER (
                PARTITION BY m.cellLatitude, m.cellLongitude
                ORDER BY POW(m.latitude - c.latitude, 2)
                       + POW(
                           (m.longitude - c.longitude) * COS(RADIANS(c.latitude)),
                           2
                         ), m.id
              ) AS pinRank
       FROM matching m
       JOIN clusters c
         ON c.cellLatitude = m.cellLatitude
        AND c.cellLongitude = m.cellLongitude
     )
     SELECT c.count, c.latitude, c.longitude, c.sightingId, c.exact,
            p.city, p.state, p.country
     FROM clusters c
     JOIN rankedPins p
       ON p.cellLatitude = c.cellLatitude
      AND p.cellLongitude = c.cellLongitude
      AND p.pinRank = 1`,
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
