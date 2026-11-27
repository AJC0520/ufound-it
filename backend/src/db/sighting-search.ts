import { createHash } from 'node:crypto'
import { GraphQLError } from 'graphql'
import type { RowDataPacket } from 'mysql2/promise'
import { pool } from './pool.ts'
import {
  clearPlaces,
  correctSpelling,
  searchSql,
  type Search,
} from './search-words.ts'
import {
  COUNT_LIMIT,
  FROM,
  JOINS,
  ORDER_BY,
  SELECT,
  SORT_KEYS,
  afterCursor,
  buildFilters,
  decodeCursor,
  encodeCursor,
  filterJoins,
  pageSize,
  toNode,
  toPage,
  toWhere,
  type SightingsArgs,
} from './sighting-sql.ts'

export type { SightingsArgs }

function facetQuery(
  column: 'sh.NAME' | 'l.COUNTRY',
  search: Search | null,
  filters: ReturnType<typeof buildFilters>,
) {
  return {
    sql: `SELECT ${column} AS value, COUNT(*) AS count
      FROM UFO_SIGHTINGS s ${filterJoins(filters, column)}
      ${search?.join.sql ?? ''}
      ${toWhere([...filters.conditions, `${column} IS NOT NULL`])}
      GROUP BY ${column} ORDER BY ${column} ASC`,
    params: [...(search?.join.params ?? []), ...filters.params],
  }
}

type SightingFacetCount = { value: string; count: number }
type SightingFacetCacheEntry = {
  at: number
  values: SightingFacetCount[]
}

const SIGHTING_FACET_TTL_MS = 60 * 60 * 1000
const SIGHTING_FACET_CACHE_SIZE = 500
const sightingFacetCache = new Map<string, SightingFacetCacheEntry>()

/** Forgets cached counts and places after sighting data changes, and for tests. */
export function clearSightingsFacetCache() {
  sightingFacetCache.clear()
  clearPlaces()
}

async function findFacetCounts(
  query: ReturnType<typeof facetQuery>,
  isFirstPage: boolean,
): Promise<SightingFacetCount[]> {
  const key = JSON.stringify([query.sql, query.params])
  const cached = sightingFacetCache.get(key)
  if (
    cached &&
    (!isFirstPage || Date.now() - cached.at < SIGHTING_FACET_TTL_MS)
  ) {
    return cached.values
  }
  if (!isFirstPage) return []
  if (cached) sightingFacetCache.delete(key)

  const [rows] = await pool.query<
    (RowDataPacket & { value: string; count: number })[]
  >(query.sql, query.params)
  const values = rows.map((row) => ({
    value: row.value,
    count: Number(row.count),
  }))

  if (sightingFacetCache.size >= SIGHTING_FACET_CACHE_SIZE) {
    sightingFacetCache.clear()
  }
  sightingFacetCache.set(key, { at: Date.now(), values })
  return values
}

/** Matches, counted up to one more than COUNT_LIMIT. */
async function countMatches(
  search: Search | null,
  filters: ReturnType<typeof buildFilters>,
) {
  const [rows] = await pool.query<(RowDataPacket & { total: number })[]>(
    `SELECT COUNT(*) AS total FROM (
       SELECT 1 FROM UFO_SIGHTINGS s ${search?.join.sql ?? ''} ${filterJoins(filters)}
       ${toWhere(filters.conditions)} LIMIT ?) counted`,
    [...(search?.join.params ?? []), ...filters.params, COUNT_LIMIT + 1],
  )
  return Number(rows[0]?.total ?? 0)
}

/**
 * A corrected spelling of a search that found nothing, only if it finds
 * something. The filters are left out of that check, so a misspelled
 * search still gets its correction while a filter is selected, even if the
 * corrected search and the filters together find nothing.
 */
async function suggestSearch(search: string | null | undefined) {
  const suggestion = await correctSpelling(search)
  if (!suggestion) return null
  const found = await countMatches(
    await searchSql(suggestion),
    buildFilters({}),
  )
  return found > 0 ? suggestion : null
}

/**
 * A page of sightings. The filter counts read every match, so they are the
 * slowest part of a broad search, and only run when asked for:
 * `shapeCounts` and `countryCounts` are functions, which GraphQL calls only
 * when the query has the field. With `startCounts` they start at once,
 * alongside the total, instead of after the page.
 */
export async function findSightings(
  args: SightingsArgs,
  { startCounts = false } = {},
) {
  const first = pageSize(args.first)
  const sort = args.sort ?? 'DATE_DESC'
  const search = await searchSql(args.search)
  const filters = buildFilters(args)
  const cursor = args.after ? decodeCursor(args.after, sort) : null
  // Keep the pre-optimization fingerprint so existing cursors remain valid.
  const queryKey = createHash('sha256')
    .update(
      JSON.stringify([
        search,
        { conditions: filters.conditions, params: filters.params },
      ]),
    )
    .digest('hex')
  if (cursor?.queryKey !== undefined && cursor.queryKey !== queryKey) {
    throw new GraphQLError(
      'after is not a valid cursor for this search or filter.',
      { extensions: { code: 'BAD_USER_INPUT' } },
    )
  }

  const shapeFacet = facetQuery('sh.NAME', search, buildFilters(args, 'shape'))
  const countryFacet = facetQuery(
    'l.COUNTRY',
    search,
    buildFilters(args, 'country'),
  )
  let shapeCounts: Promise<SightingFacetCount[]> | undefined
  let countryCounts: Promise<SightingFacetCount[]> | undefined
  const loadShapeCounts = () =>
    (shapeCounts ??= findFacetCounts(shapeFacet, !cursor))
  const loadCountryCounts = () =>
    (countryCounts ??= findFacetCounts(countryFacet, !cursor))
  if (startCounts) {
    // Started before anything awaits them, so a failure that ends the
    // request first must not crash the process as an unhandled rejection.
    loadShapeCounts().catch(() => {})
    loadCountryCounts().catch(() => {})
  }

  // The total covers every page, so it ignores the cursor.
  const total = cursor?.total ?? (await countMatches(search, filters))
  const capped = total > COUNT_LIMIT
  const suggestion =
    total === 0 && !cursor ? await suggestSearch(args.search) : null

  // With many matches, the date sorts read in date order and stop after a
  // page. City and shape cannot be read in order, so they use the join.
  const joinedSort = SORT_KEYS[sort].missingLast
  const joins = joinedSort
    ? filterJoins(filters, SORT_KEYS[sort].column)
    : JOINS
  let from = `FROM UFO_SIGHTINGS s ${joins}`
  const conditions: string[] = []
  const params: (string | number)[] = []
  if (search && capped && !SORT_KEYS[sort].missingLast) {
    conditions.push(search.condition.sql)
    params.push(...search.condition.params)
  } else if (search) {
    from = `FROM UFO_SIGHTINGS s ${search.join.sql} ${joins}`
    params.push(...search.join.params)
  }
  conditions.push(...filters.conditions)
  params.push(...filters.params)

  if (cursor) {
    const after = afterCursor(cursor)
    conditions.push(after.condition)
    params.push(...after.params)
  }

  const orderedPage = `${from} ${toWhere(conditions)} ORDER BY ${ORDER_BY[sort]} LIMIT ?`
  // Sorting full rows (including TEXT) joined both dimensions for every match.
  // Materialize only the selected IDs, then hydrate at most first + 1 rows.
  const sql = joinedSort
    ? `${SELECT} ${FROM}
       JOIN (SELECT s.UFO_SIGHTING_ID AS id ${orderedPage}) page
         ON page.id = s.UFO_SIGHTING_ID
       ORDER BY ${ORDER_BY[sort]}`
    : `${SELECT} ${orderedPage}`

  const [rows] = await pool.query<RowDataPacket[]>(sql, [...params, first + 1])

  return {
    ...toPage(rows, first, (row) =>
      encodeCursor(sort, row, { total, queryKey }),
    ),
    totalCount: Math.min(total, COUNT_LIMIT),
    totalCountCapped: capped,
    shapeCounts: loadShapeCounts,
    countryCounts: loadCountryCounts,
    suggestion,
  }
}

export async function findSightingById(id: string) {
  // MySQL reads '1abc' as 1 when comparing it with a number column, which
  // would show the wrong sighting instead of "not found".
  if (!/^\d+$/.test(id)) return null

  const [rows] = await pool.query<RowDataPacket[]>(
    `${SELECT} ${FROM} WHERE s.UFO_SIGHTING_ID = ?`,
    [id],
  )
  return rows[0] ? toNode(rows[0]) : null
}

/**
 * One page of a user's sightings, most recently submitted first. Uses the
 * same order and cursors as the public list's POSTED_DESC sort, so reports
 * submitted at the same second are neither repeated nor skipped.
 */
export async function findSightingsByUserId(
  userId: number,
  args: { first?: number | null; after?: string | null } = {},
) {
  const first = pageSize(args.first)
  const sort = 'POSTED_DESC'
  const conditions = ['s.CREATED_BY_USER_ID = ?']
  const params: (string | number)[] = [userId]
  if (args.after) {
    const after = afterCursor(decodeCursor(args.after, sort))
    conditions.push(after.condition)
    params.push(...after.params)
  }

  // A user has few sightings next to the dataset, and the foreign key's
  // index on CREATED_BY_USER_ID finds them, so the count needs no limit.
  const [[countRows], [rows]] = await Promise.all([
    pool.query<(RowDataPacket & { total: number })[]>(
      'SELECT COUNT(*) AS total FROM UFO_SIGHTINGS WHERE CREATED_BY_USER_ID = ?',
      [userId],
    ),
    pool.query<RowDataPacket[]>(
      `${SELECT} ${FROM} ${toWhere(conditions)} ORDER BY ${ORDER_BY[sort]} LIMIT ?`,
      [...params, first + 1],
    ),
  ])

  return {
    ...toPage(rows, first, (row) => encodeCursor(sort, row)),
    totalCount: countRows[0]?.total ?? 0,
  }
}

export async function findShapes(): Promise<string[]> {
  const [rows] = await pool.query<(RowDataPacket & { value: string })[]>(
    'SELECT DISTINCT NAME AS value FROM SHAPES WHERE NAME IS NOT NULL ORDER BY NAME ASC',
  )
  return rows.map((row) => row.value)
}

// Only countries with a sighting. A location outlives its sightings when
// they are deleted, and its country would be a filter option that never
// matches anything.
export const COUNTRIES_SQL =
  'SELECT DISTINCT l.COUNTRY AS value FROM LOCATIONS l WHERE l.COUNTRY IS NOT NULL AND EXISTS (SELECT 1 FROM UFO_SIGHTINGS s WHERE s.LOCATION_ID = l.LOCATION_ID) ORDER BY value ASC'

export async function findCountries(): Promise<string[]> {
  const [rows] =
    await pool.query<(RowDataPacket & { value: string })[]>(COUNTRIES_SQL)
  return rows.map((row) => row.value)
}
