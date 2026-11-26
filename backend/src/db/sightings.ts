import { createHash } from 'node:crypto'
import { GraphQLError } from 'graphql'
import type {
  PoolConnection,
  ResultSetHeader,
  RowDataPacket,
} from 'mysql2/promise'
import type { NewSighting } from '../validate-sighting.ts'
import { pool } from './pool.ts'

export interface SightingsArgs {
  search?: string | null
  filter?: {
    shape?: string[] | null
    country?: string[] | null
    state?: string | null
    dateFrom?: string | null
    dateTo?: string | null
    bounds?: {
      south: number
      west: number
      north: number
      east: number
    } | null
  } | null
  sort?: keyof typeof ORDER_BY | null
  first?: number | null
  after?: string | null
}

const LOCATION_JOIN = 'LEFT JOIN LOCATIONS l ON l.LOCATION_ID = s.LOCATION_ID'
const SHAPE_JOIN = 'LEFT JOIN SHAPES sh ON sh.SHAPE_ID = s.SHAPE_ID'
const JOINS = `${LOCATION_JOIN} ${SHAPE_JOIN}`

const FROM = `FROM UFO_SIGHTINGS s ${JOINS}`

const SELECT = `
  SELECT
    s.UFO_SIGHTING_ID AS id,
    s.SIGHTING_DATETIME AS datetime,
    NULLIF(l.CITY, '') AS city,
    l.STATE AS state,
    l.COUNTRY AS country,
    sh.NAME AS shape,
    s.DURATION_SECONDS AS durationSeconds,
    s.COMMENTS AS comments,
    s.DATE_POSTED AS datePosted,
    s.LATITUDE AS latitude,
    s.LONGITUDE AS longitude,
    s.IS_USER_SUBMITTED AS userSubmitted,
    l.LOCATION_UNCERTAIN AS locationUncertain,
    s.CREATED_BY_USER_ID AS createdByUserId`

// Looked up here, never built from user input, so it cannot inject SQL.
// The id breaks ties so pages stay stable when values repeat.
const ORDER_BY = {
  DATE_DESC: 's.SIGHTING_DATETIME DESC, s.UFO_SIGHTING_ID DESC',
  DATE_ASC: 's.SIGHTING_DATETIME ASC, s.UFO_SIGHTING_ID ASC',
  POSTED_DESC: 's.DATE_POSTED DESC, s.UFO_SIGHTING_ID DESC',
  CITY_ASC: "NULLIF(l.CITY, '') IS NULL, l.CITY ASC, s.UFO_SIGHTING_ID ASC",
  SHAPE_ASC: "NULLIF(sh.NAME, '') IS NULL, sh.NAME ASC, s.UFO_SIGHTING_ID ASC",
}

type SightingSort = keyof typeof ORDER_BY

// The column each sort pages on. Both dates are always set, so the date
// sorts stay a plain column an index can serve.
const SORT_KEYS: Record<
  SightingSort,
  {
    column: string
    field: 'datetime' | 'datePosted' | 'city' | 'shape'
    descending: boolean
    missingLast: boolean
  }
> = {
  DATE_DESC: {
    column: 's.SIGHTING_DATETIME',
    field: 'datetime',
    descending: true,
    missingLast: false,
  },
  DATE_ASC: {
    column: 's.SIGHTING_DATETIME',
    field: 'datetime',
    descending: false,
    missingLast: false,
  },
  POSTED_DESC: {
    column: 's.DATE_POSTED',
    field: 'datePosted',
    descending: true,
    missingLast: false,
  },
  CITY_ASC: {
    column: 'l.CITY',
    field: 'city',
    descending: false,
    missingLast: true,
  },
  SHAPE_ASC: {
    column: 'sh.NAME',
    field: 'shape',
    descending: false,
    missingLast: true,
  },
}

// MySQL gives "2005-01-01 00:30:00"; the API uses ISO 8601 without timezone.
function toNode(row: RowDataPacket) {
  return {
    ...row,
    id: String(row.id),
    datetime: row.datetime?.replace(' ', 'T') ?? null,
    datePosted: row.datePosted?.replace(' ', 'T') ?? null,
    // BOOLEAN is TINYINT(1) in MySQL, so it arrives as 0 or 1.
    userSubmitted: Boolean(row.userSubmitted),
    // NULL when the sighting has no location, which is not uncertain.
    locationUncertain: Boolean(row.locationUncertain),
    createdByUserId:
      row.createdByUserId == null ? null : Number(row.createdByUserId),
  }
}

// MySQL's default InnoDB stopwords. They and words under 3 letters are not
// in the FULLTEXT index, so requiring one would make the search find nothing.
const STOPWORDS = new Set(
  'a about an are as at be by com de en for from how i in is it la of on or that the this to was what when where who will with und www'.split(
    ' ',
  ),
)

// The dataset stores countries as lowercase ISO codes, so "norway" has to
// become "no". Codes that are not countries (EU, UN) are harmless here,
// since no location uses them.
const regionNames = new Intl.DisplayNames(['en'], { type: 'region' })
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
const COUNTRY_NAMES = [...LETTERS].flatMap((first) =>
  [...LETTERS].flatMap((second) => {
    const code = first + second
    const name = regionNames.of(code)
    return name && name !== code
      ? [{ code: code.toLowerCase(), words: name.toLowerCase().split(/\s+/) }]
      : []
  }),
)

/** Countries with a word in their name that starts with `word`. */
function countryCodes(word: string) {
  return COUNTRY_NAMES.filter(({ words }) =>
    words.some((name) => name.startsWith(word)),
  ).map(({ code }) => code)
}

// Only letters and digits are kept, so characters like - * " % are neither
// boolean mode operators nor LIKE wildcards. Filler words are dropped,
// unless the search is nothing else.
function searchWords(search: string) {
  const words = search.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  const meaningful = words.filter((word) => !STOPWORDS.has(word))
  return meaningful.length ? meaningful : words
}

type Place = {
  id: number
  cityWords: string[]
  state: string | null
  country: string | null
}
type Places = {
  places: Place[]
  shapes: { id: number; name: string }[]
  /** Every word in a city, shape or country name, and how many places use it. */
  words: Map<string, number>
}

let placesCache: Promise<Places> | null = null

// Finding "york" in "new york" with '% york%' cannot use an index, so MySQL
// would read all 33,000 locations for each of the four queries a search
// runs. Matching words against the places here takes about a millisecond.
function loadPlaces() {
  placesCache ??= Promise.all([
    pool.query<RowDataPacket[]>(
      'SELECT LOCATION_ID AS id, CITY AS city, STATE AS state, COUNTRY AS country FROM LOCATIONS',
    ),
    pool.query<RowDataPacket[]>(
      'SELECT SHAPE_ID AS id, NAME AS name FROM SHAPES',
    ),
  ]).then(([[locations], [shapes]]) => {
    const places: Place[] = locations.map((row) => ({
      id: row.id,
      cityWords: String(row.city)
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean),
      state: row.state,
      country: row.country,
    }))
    const names = shapes.map((row) => ({ id: row.id, name: String(row.name) }))

    const words = new Map<string, number>()
    for (const word of [
      ...places.flatMap(({ cityWords }) => cityWords),
      ...names.map(({ name }) => name),
      ...COUNTRY_NAMES.flatMap(({ words }) => words),
    ]) {
      words.set(word, (words.get(word) ?? 0) + 1)
    }
    return { places, shapes: names, words }
  })
  // Try again on the next search instead of keeping the failure.
  placesCache.catch(() => (placesCache = null))
  return placesCache
}

type Sql = { sql: string; params: (string | number)[] }

const inList = (column: string, values: (string | number)[]): Sql => ({
  sql: `${column} IN (${values.map(() => '?').join(', ')})`,
  params: values,
})

const joinSql = (parts: Sql[], separator: string): Sql => ({
  sql: parts.map(({ sql }) => sql).join(separator),
  params: parts.flatMap(({ params }) => params),
})

function anyOf(parts: Sql[]): Sql {
  if (!parts.length) return { sql: 'FALSE', params: [] }
  const { sql, params } = joinSql(parts, ' OR ')
  return { sql: `(${sql})`, params }
}

// Above this many places, such as "us" or "ca", MySQL looks them up itself
// through the STATE and COUNTRY indexes, so the query stays small.
const MAX_PLACE_IDS = 1000

/** How one search word can match: by place or shape, and by comments. */
function wordSql(word: string, { places, shapes }: Places) {
  const codes = countryCodes(word)
  const placeIds = places
    .filter(
      ({ cityWords, state, country }) =>
        cityWords.some((cityWord) => cityWord.startsWith(word)) ||
        state === word ||
        (country !== null && codes.includes(country)),
    )
    .map(({ id }) => id)
  const shapeIds = shapes
    .filter(({ name }) => name.startsWith(word))
    .map(({ id }) => id)

  const metadata: Sql[] = []
  if (placeIds.length > MAX_PLACE_IDS) {
    metadata.push({
      sql: `s.LOCATION_ID IN (SELECT LOCATION_ID FROM LOCATIONS
        WHERE CITY LIKE ? OR CITY LIKE ? OR STATE = ?
        ${codes.length ? `OR ${inList('COUNTRY', codes).sql}` : ''})`,
      params: [`${word}%`, `% ${word}%`, word, ...codes],
    })
  } else if (placeIds.length) {
    metadata.push(inList('s.LOCATION_ID', placeIds))
  }
  if (shapeIds.length) metadata.push(inList('s.SHAPE_ID', shapeIds))

  // Shorter words and stopwords are not in the FULLTEXT index.
  const inComments = word.length >= 3 && !STOPWORDS.has(word)
  return {
    word,
    metadata: metadata.length ? anyOf(metadata) : null,
    comments: inComments
      ? {
          sql: 'MATCH(s.COMMENTS) AGAINST (? IN BOOLEAN MODE)',
          params: [`+${word}`],
        }
      : null,
  }
}

type Search = { join: Sql; condition: Sql }

/**
 * Sightings where every search word is in the city, state, country, shape
 * or comments, written two ways.
 *
 * `condition` is checked row by row, which is fast when many match, since
 * reading in date order fills a page within a few rows.
 *
 * `join` is fast when few match. A sighting matches either with every word
 * in the comments, which one FULLTEXT lookup finds, or with some word in
 * its place or shape. So there is one lookup for the first case and one
 * per word for the second, each through an index. Looking words up one by
 * one in the comments instead made "bright light" three times slower.
 */
async function searchSql(
  search: string | null | undefined,
): Promise<Search | null> {
  const words = searchWords(search ?? '')
  if (!words.length) return null

  const places = await loadPlaces()
  const matches = words.map((word) => wordSql(word, places))
  const anyField = matches.map(({ metadata, comments }) =>
    anyOf([metadata, comments].filter((part) => part !== null)),
  )
  const condition = joinSql(anyField, ' AND ')

  // A word that can match nothing means no sighting has every word.
  // Otherwise every word has the comments or a place, so `parts` below is
  // never empty.
  if (matches.some(({ metadata, comments }) => !metadata && !comments)) {
    return {
      join: { sql: 'JOIN (SELECT NULL AS id) matches ON FALSE', params: [] },
      condition,
    }
  }

  const parts: Sql[] = []
  if (matches.every(({ comments }) => comments)) {
    parts.push({
      sql: 'SELECT UFO_SIGHTING_ID AS id FROM UFO_SIGHTINGS s WHERE MATCH(s.COMMENTS) AGAINST (? IN BOOLEAN MODE)',
      params: [words.map((word) => `+${word}`).join(' ')],
    })
  }
  matches.forEach(({ metadata }, i) => {
    if (!metadata) return
    const others = anyField.filter((_, j) => j !== i)
    const where = joinSql([metadata, ...others], ' AND ')
    parts.push({
      sql: `SELECT s.UFO_SIGHTING_ID AS id FROM UFO_SIGHTINGS s WHERE ${where.sql}`,
      params: where.params,
    })
  })
  const ids = joinSql(parts, ' UNION ')

  return {
    join: {
      sql: `JOIN (${ids.sql}) matches ON matches.id = s.UFO_SIGHTING_ID`,
      params: ids.params,
    },
    condition,
  }
}

function buildFilters({ filter }: SightingsArgs, omit?: 'shape' | 'country') {
  const conditions: string[] = []
  const params: (string | number)[] = []

  const shapes = filter?.shape?.filter(Boolean) ?? []
  if (omit !== 'shape' && shapes.length) {
    conditions.push(`sh.NAME IN (${shapes.map(() => '?').join(', ')})`)
    params.push(...shapes)
  }
  const countries = filter?.country?.filter(Boolean) ?? []
  if (omit !== 'country' && countries.length) {
    conditions.push(`l.COUNTRY IN (${countries.map(() => '?').join(', ')})`)
    params.push(...countries)
  }
  if (filter?.state) {
    conditions.push('l.STATE = ?')
    params.push(filter.state)
  }
  if (filter?.dateFrom) {
    conditions.push('s.SIGHTING_DATETIME >= ?')
    params.push(filter.dateFrom)
  }
  if (filter?.dateTo) {
    // dateTo is inclusive, so compare with the start of the next day.
    conditions.push('s.SIGHTING_DATETIME < DATE_ADD(?, INTERVAL 1 DAY)')
    params.push(filter.dateTo)
  }
  if (filter?.bounds) {
    const { south, west, north, east } = filter.bounds
    conditions.push('s.LATITUDE BETWEEN ? AND ?', 's.LONGITUDE BETWEEN ? AND ?')
    params.push(south, north, west, east)
  }

  return {
    conditions,
    params,
    location:
      (omit !== 'country' && countries.length > 0) || Boolean(filter?.state),
    shape: omit !== 'shape' && shapes.length > 0,
  }
}

const toWhere = (conditions: string[]) =>
  conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''

function filterJoins(
  filters: ReturnType<typeof buildFilters>,
  column?: string,
) {
  return [
    filters.location || column?.startsWith('l.') ? LOCATION_JOIN : '',
    filters.shape || column?.startsWith('sh.') ? SHAPE_JOIN : '',
  ].join(' ')
}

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
  placesCache = null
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

// The last row of a page, so the next page can seek past it instead of
// skipping rows with OFFSET. `value` is null for a missing city or shape.
interface Cursor {
  sort: SightingSort
  value: string | null
  id: number
  total?: number
  queryKey?: string
}

function encodeCursor(
  sort: SightingSort,
  row: RowDataPacket,
  count?: { total: number; queryKey: string },
) {
  const value: string | null = row[SORT_KEYS[sort].field] || null
  const cursor: Cursor = { sort, value, id: row.id, ...count }
  return Buffer.from(JSON.stringify(cursor)).toString('base64')
}

function decodeCursor(text: string, sort: SightingSort): Cursor {
  let cursor: Partial<Cursor> | null = null
  try {
    cursor = JSON.parse(Buffer.from(text, 'base64').toString())
  } catch {
    // Rejected below.
  }
  const valueIsValid =
    typeof cursor?.value === 'string' ||
    (cursor?.value === null && SORT_KEYS[sort].missingLast)

  if (
    cursor?.sort !== sort ||
    !valueIsValid ||
    !Number.isSafeInteger(cursor.id) ||
    ((cursor.total !== undefined || cursor.queryKey !== undefined) &&
      (typeof cursor.total !== 'number' ||
        !Number.isSafeInteger(cursor.total) ||
        cursor.total < 0 ||
        cursor.total > COUNT_LIMIT + 1 ||
        typeof cursor.queryKey !== 'string'))
  ) {
    throw new GraphQLError('after is not a valid cursor for this sort.', {
      extensions: { code: 'BAD_USER_INPUT' },
    })
  }
  return cursor as Cursor
}

// Written out instead of a row comparison so MySQL can use the date index.
function afterCursor({ sort, value, id }: Cursor) {
  const { column, descending, missingLast } = SORT_KEYS[sort]

  // Missing values come last, ordered by id.
  const missing = `NULLIF(${column}, '') IS NULL`
  if (value === null) {
    return { condition: `(${missing} AND s.UFO_SIGHTING_ID > ?)`, params: [id] }
  }

  const op = descending ? '<' : '>'
  const seek = `${column} ${op} ? OR (${column} = ? AND s.UFO_SIGHTING_ID ${op} ?)`
  return {
    condition: missingLast ? `(${missing} OR ${seek})` : `(${seek})`,
    params: [value, value, id],
  }
}

const pageSize = (first?: number | null) =>
  Math.min(Math.max(first ?? 20, 1), 100)

// The rows are fetched with one extra, which tells whether there is a next
// page and is left out of the page itself.
function toPage(
  rows: RowDataPacket[],
  first: number,
  cursorOf: (row: RowDataPacket) => string,
) {
  const edges = rows.slice(0, first).map((row) => ({
    cursor: cursorOf(row),
    node: toNode(row),
  }))
  return {
    edges,
    pageInfo: {
      hasNextPage: rows.length > first,
      endCursor: edges.at(-1)?.cursor ?? null,
    },
  }
}

// Counting every match would take longer the more there are, so the count
// stops here and the API reports that there are more.
const COUNT_LIMIT = 10_000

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
 * How many letters must be added, removed, changed or swapped with the next
 * one to turn `a` into `b`, or Infinity if more than `max`. Swapped letters
 * count once, since "lihgt" is as common a typo as "ligt".
 */
function editDistance(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return Infinity
  let beforePrevious: number[] = []
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const current = [i]
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        current[j] = Math.min(current[j], beforePrevious[j - 2] + 1)
      }
    }
    // The distance never shrinks in later rows, so stop early. Two rows
    // are checked, since a swap looks back two.
    if (Math.min(...current, ...previous) > max) return Infinity
    beforePrevious = previous
    previous = current
  }
  return previous[b.length] <= max ? previous[b.length] : Infinity
}

/**
 * A search with misspelled place and shape names corrected, such as
 * "trondheim" for "tronheim", or null. Only called when the search found
 * nothing, and only suggested if it finds something with the same filters.
 */
async function suggestSearch(
  search: string | null | undefined,
  filters: ReturnType<typeof buildFilters>,
) {
  const { words } = await loadPlaces()
  let changed = false
  const suggested = searchWords(search ?? '').map((word) => {
    // Short words have too many neighbours to guess from.
    if (word.length < 4 || words.has(word)) return word
    const max = word.length < 6 ? 1 : 2
    let best = { word, distance: Infinity, places: 0 }
    for (const [candidate, places] of words) {
      const distance = editDistance(word, candidate, max)
      if (distance > max) continue
      // The closest word, and of those the one most places share.
      if (
        distance < best.distance ||
        (distance === best.distance && places > best.places)
      ) {
        best = { word: candidate, distance, places }
      }
    }
    if (best.word !== word) changed = true
    return best.word
  })
  if (!changed) return null

  const suggestion = suggested.join(' ')
  const found = await countMatches(await searchSql(suggestion), filters)
  return found > 0 ? suggestion : null
}

export async function findSightings(args: SightingsArgs) {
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

  // The total covers every page, so it ignores the cursor.
  const shapeFacet = facetQuery('sh.NAME', search, buildFilters(args, 'shape'))
  const countryFacet = facetQuery(
    'l.COUNTRY',
    search,
    buildFilters(args, 'country'),
  )
  const [total, [shapeCounts, countryCounts]] = await Promise.all([
    cursor?.total ?? countMatches(search, filters),
    Promise.all([
      findFacetCounts(shapeFacet, !cursor),
      findFacetCounts(countryFacet, !cursor),
    ]),
  ])
  const capped = total > COUNT_LIMIT
  const suggestion =
    total === 0 && !cursor ? await suggestSearch(args.search, filters) : null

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
    shapeCounts,
    countryCounts,
    suggestion,
  }
}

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

// The last favorite of a page: when it was saved, and which sighting it is,
// since several can be saved in the same second.
interface FavoriteCursor {
  savedAt: string
  id: number
}

function encodeFavoriteCursor(row: RowDataPacket) {
  const cursor: FavoriteCursor = { savedAt: row.savedAt, id: row.id }
  return Buffer.from(JSON.stringify(cursor)).toString('base64')
}

function decodeFavoriteCursor(text: string): FavoriteCursor {
  let cursor: Partial<FavoriteCursor> | null = null
  try {
    cursor = JSON.parse(Buffer.from(text, 'base64').toString())
  } catch {
    // Rejected below.
  }
  if (
    typeof cursor?.savedAt !== 'string' ||
    !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(cursor.savedAt) ||
    !Number.isSafeInteger(cursor.id)
  ) {
    throw new GraphQLError('after is not a valid cursor for favorites.', {
      extensions: { code: 'BAD_USER_INPUT' },
    })
  }
  return cursor as FavoriteCursor
}

/**
 * One page of the sightings the user has saved, the most recently saved
 * first. The sighting's id breaks ties between favorites saved in the same
 * second, so no page repeats or skips one.
 */
export async function findFavoriteSightings(
  userId: number,
  args: { first?: number | null; after?: string | null } = {},
) {
  const first = pageSize(args.first)
  const conditions = ['f.USER_ID = ?']
  const params: (string | number)[] = [userId]
  if (args.after) {
    const { savedAt, id } = decodeFavoriteCursor(args.after)
    conditions.push(
      '(f.CREATED_AT < ? OR (f.CREATED_AT = ? AND f.UFO_SIGHTING_ID < ?))',
    )
    params.push(savedAt, savedAt, id)
  }

  // The primary key starts with USER_ID, so a user's favorites are found
  // without reading the rest, and the count needs no limit.
  const [[countRows], [rows]] = await Promise.all([
    pool.query<(RowDataPacket & { total: number })[]>(
      'SELECT COUNT(*) AS total FROM FAVORITES WHERE USER_ID = ?',
      [userId],
    ),
    pool.query<RowDataPacket[]>(
      `${SELECT}, f.CREATED_AT AS savedAt
       FROM FAVORITES f
       JOIN UFO_SIGHTINGS s ON s.UFO_SIGHTING_ID = f.UFO_SIGHTING_ID ${JOINS}
       ${toWhere(conditions)}
       ORDER BY f.CREATED_AT DESC, f.UFO_SIGHTING_ID DESC
       LIMIT ?`,
      [...params, first + 1],
    ),
  ])

  return {
    ...toPage(rows, first, encodeFavoriteCursor),
    totalCount: countRows[0]?.total ?? 0,
  }
}

export async function findShapes(): Promise<string[]> {
  const [rows] = await pool.query<(RowDataPacket & { value: string })[]>(
    'SELECT DISTINCT NAME AS value FROM SHAPES WHERE NAME IS NOT NULL ORDER BY NAME ASC',
  )
  return rows.map((row) => row.value)
}

// Finding a day of the year has to read every date, since an index on the full
// date can't help. So the answer is kept for a while, one for each date.
const ON_THIS_DAY_TTL_MS = 60 * 60 * 1000
const ON_THIS_DAY_SIGHTINGS = 3
// February has 29, to include the leap years.
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

type OnThisDay = {
  count: number
  sightings: ReturnType<typeof toNode>[]
}
const onThisDayCache = new Map<string, { at: number; value: OnThisDay }>()

/** Forgets the kept answers. For tests, and when a new sighting comes in. */
export function clearOnThisDayCache() {
  onThisDayCache.clear()
}

/**
 * How many sightings there have been on a day of the year, in any year, and
 * the oldest few that have a description. The date comes from the client,
 * since "today" depends on where the user is.
 */
export async function findOnThisDay(
  month: number,
  day: number,
): Promise<OnThisDay> {
  const days = DAYS_IN_MONTH[month - 1]
  if (days === undefined || day < 1 || day > days) {
    throw new GraphQLError(`${month}/${day} is not a date.`, {
      extensions: { code: 'BAD_USER_INPUT' },
    })
  }

  const key = `${month}-${day}`
  const cached = onThisDayCache.get(key)
  if (cached && Date.now() - cached.at < ON_THIS_DAY_TTL_MS) {
    return cached.value
  }

  const onDate =
    'MONTH(s.SIGHTING_DATETIME) = ? AND DAY(s.SIGHTING_DATETIME) = ?'
  const [[counts], [rows]] = await Promise.all([
    pool.query<(RowDataPacket & { total: number })[]>(
      `SELECT COUNT(*) AS total FROM UFO_SIGHTINGS s WHERE ${onDate}`,
      [month, day],
    ),
    pool.query<RowDataPacket[]>(
      `${SELECT} ${FROM} WHERE ${onDate}
         AND s.COMMENTS IS NOT NULL AND s.COMMENTS <> ''
       ORDER BY s.SIGHTING_DATETIME ASC, s.UFO_SIGHTING_ID ASC LIMIT ?`,
      [month, day, ON_THIS_DAY_SIGHTINGS],
    ),
  ])
  const value = {
    count: Number(counts[0]?.total ?? 0),
    sightings: rows.map(toNode),
  }
  onThisDayCache.set(key, { at: Date.now(), value })
  return value
}

export async function findCountries(): Promise<string[]> {
  const [rows] = await pool.query<(RowDataPacket & { value: string })[]>(
    'SELECT DISTINCT COUNTRY AS value FROM LOCATIONS WHERE COUNTRY IS NOT NULL ORDER BY COUNTRY ASC',
  )
  return rows.map((row) => row.value)
}

/**
 * The id of the location, created if it does not exist yet. Safe to call
 * from concurrent requests for the same place, also with no state or
 * country, since the unique key treats NULL as '' (migrations/009).
 */
export async function findOrCreateLocation(
  connection: PoolConnection,
  city: string,
  state: string | null,
  country: string | null,
): Promise<number> {
  // Looking up first leaves the auto-increment counter alone for places
  // that already exist, which is most submissions.
  const [locations] = await connection.query<RowDataPacket[]>(
    `SELECT LOCATION_ID FROM LOCATIONS
       WHERE CITY = ? AND STATE <=> ? AND COUNTRY <=> ? LIMIT 1`,
    [city, state, country],
  )
  const found: number | undefined = locations[0]?.LOCATION_ID
  if (found !== undefined) return found

  // Another request may insert the same place between the SELECT and here.
  // The unique key then makes this insert wait for it and hit the duplicate,
  // and LAST_INSERT_ID(col) makes insertId the existing id.
  const [created] = await connection.query<ResultSetHeader>(
    `INSERT INTO LOCATIONS (CITY, STATE, COUNTRY) VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE LOCATION_ID = LAST_INSERT_ID(LOCATION_ID)`,
    [city, state, country],
  )
  return created.insertId
}

async function findOrCreateReferences(
  connection: PoolConnection,
  sighting: NewSighting,
) {
  const locationId = await findOrCreateLocation(
    connection,
    sighting.city,
    sighting.state,
    sighting.country,
  )

  const [shape] = await connection.query<ResultSetHeader>(
    `INSERT INTO SHAPES (NAME) VALUES (?)
       ON DUPLICATE KEY UPDATE SHAPE_ID = LAST_INSERT_ID(SHAPE_ID)`,
    [sighting.shape],
  )

  return { locationId, shapeId: shape.insertId }
}

export async function insertSighting(sighting: NewSighting, userId: number) {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const { locationId, shapeId } = await findOrCreateReferences(
      connection,
      sighting,
    )

    const [inserted] = await connection.query<ResultSetHeader>(
      `INSERT INTO UFO_SIGHTINGS (SIGHTING_DATETIME, LOCATION_ID, SHAPE_ID,
         DURATION_SECONDS, COMMENTS, DATE_POSTED, LATITUDE, LONGITUDE,
         IS_USER_SUBMITTED, CREATED_BY_USER_ID)
       VALUES (?, ?, ?, ?, ?, NOW(), ?, ?, TRUE, ?)`,
      [
        sighting.datetime,
        locationId,
        shapeId,
        sighting.durationSeconds,
        sighting.comments,
        sighting.latitude,
        sighting.longitude,
        userId,
      ],
    )

    const [rows] = await connection.query<RowDataPacket[]>(
      `${SELECT} ${FROM} WHERE s.UFO_SIGHTING_ID = ?`,
      [inserted.insertId],
    )
    await connection.commit()
    // A new sighting may belong to any date's answer, or to a map group.
    clearOnThisDayCache()
    clearClusterCache()
    clearSightingsFacetCache()
    return toNode(rows[0])
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

export async function deleteSightingById(id: string, userId: number) {
  const [result] = await pool.query<ResultSetHeader>(
    'DELETE FROM UFO_SIGHTINGS WHERE UFO_SIGHTING_ID = ? AND CREATED_BY_USER_ID = ?',
    [id, userId],
  )
  if (result.affectedRows !== 1) {
    throw new GraphQLError('You can only delete your own sightings.', {
      extensions: { code: 'FORBIDDEN' },
    })
  }
  clearOnThisDayCache()
  clearClusterCache()
  clearSightingsFacetCache()
  return id
}

export async function updateSightingById(
  id: string,
  sighting: NewSighting,
  userId: number,
) {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [owned] = await connection.query<RowDataPacket[]>(
      'SELECT UFO_SIGHTING_ID FROM UFO_SIGHTINGS WHERE UFO_SIGHTING_ID = ? AND CREATED_BY_USER_ID = ? FOR UPDATE',
      [id, userId],
    )
    if (owned.length === 0) {
      throw new GraphQLError('You can only edit your own sightings.', {
        extensions: { code: 'FORBIDDEN' },
      })
    }
    const { locationId, shapeId } = await findOrCreateReferences(
      connection,
      sighting,
    )
    await connection.query<ResultSetHeader>(
      `UPDATE UFO_SIGHTINGS SET SIGHTING_DATETIME = ?, LOCATION_ID = ?, SHAPE_ID = ?,
       DURATION_SECONDS = ?, COMMENTS = ?, LATITUDE = ?, LONGITUDE = ?
       WHERE UFO_SIGHTING_ID = ? AND CREATED_BY_USER_ID = ?`,
      [
        sighting.datetime,
        locationId,
        shapeId,
        sighting.durationSeconds,
        sighting.comments,
        sighting.latitude,
        sighting.longitude,
        id,
        userId,
      ],
    )
    const [rows] = await connection.query<RowDataPacket[]>(
      `${SELECT} ${FROM} WHERE s.UFO_SIGHTING_ID = ?`,
      [id],
    )
    await connection.commit()
    // The sighting may have moved to another map group, date or filter.
    clearOnThisDayCache()
    clearClusterCache()
    clearSightingsFacetCache()
    return toNode(rows[0])
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}
