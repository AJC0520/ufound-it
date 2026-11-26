import { GraphQLError } from 'graphql'
import type { RowDataPacket } from 'mysql2/promise'

// The SQL pieces, row mapping and cursors that the sighting queries share.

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
export const JOINS = `${LOCATION_JOIN} ${SHAPE_JOIN}`

export const FROM = `FROM UFO_SIGHTINGS s ${JOINS}`

export const SELECT = `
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
export const ORDER_BY = {
  DATE_DESC: 's.SIGHTING_DATETIME DESC, s.UFO_SIGHTING_ID DESC',
  DATE_ASC: 's.SIGHTING_DATETIME ASC, s.UFO_SIGHTING_ID ASC',
  POSTED_DESC: 's.DATE_POSTED DESC, s.UFO_SIGHTING_ID DESC',
  CITY_ASC: "NULLIF(l.CITY, '') IS NULL, l.CITY ASC, s.UFO_SIGHTING_ID ASC",
  SHAPE_ASC: "NULLIF(sh.NAME, '') IS NULL, sh.NAME ASC, s.UFO_SIGHTING_ID ASC",
}

type SightingSort = keyof typeof ORDER_BY

// The column each sort pages on. Both dates are always set, so the date
// sorts stay a plain column an index can serve.
export const SORT_KEYS: Record<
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
export function toNode(row: RowDataPacket) {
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

// So % and _ typed in the search match themselves instead of anything.
const escapeLike = (text: string) => text.replace(/[\\%_]/g, '\\$&')

// MySQL's default InnoDB stopwords. They and words under 3 letters are not
// in the FULLTEXT index, so requiring one would make the search find nothing.
const STOPWORDS = new Set(
  'a about an are as at be by com de en for from how i in is it la of on or that the this to was what when where who will with und www'.split(
    ' ',
  ),
)

// Requires every word ("+bright +light"). Only letters and digits are kept,
// so characters like - * " are not read as boolean mode operators.
function commentWords(search: string) {
  const words = search.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
  return words
    .filter((word) => word.length >= 3 && !STOPWORDS.has(word))
    .map((word) => `+${word}`)
    .join(' ')
}

/**
 * Sightings whose city or shape starts with the search, or whose comments
 * contain every word, written two ways. `join` finds the matches through
 * each index and joins them with UNION, which is fast when few match.
 * `condition` is one OR that MySQL checks row by row, which is fast when
 * many match, since reading in date order fills a page within a few rows.
 */
export function searchSql(search: string) {
  const prefix = `${escapeLike(search.trim())}%`
  const words = commentWords(search)
  const params = words ? [prefix, prefix, words] : [prefix, prefix]

  const parts = [
    `SELECT s.UFO_SIGHTING_ID AS id FROM UFO_SIGHTINGS s
       JOIN LOCATIONS l ON l.LOCATION_ID = s.LOCATION_ID WHERE l.CITY LIKE ?`,
    `SELECT s.UFO_SIGHTING_ID FROM UFO_SIGHTINGS s
       JOIN SHAPES sh ON sh.SHAPE_ID = s.SHAPE_ID WHERE sh.NAME LIKE ?`,
  ]
  const alternatives = ['l.CITY LIKE ?', 'sh.NAME LIKE ?']
  if (words) {
    parts.push(
      'SELECT UFO_SIGHTING_ID FROM UFO_SIGHTINGS WHERE MATCH(COMMENTS) AGAINST (? IN BOOLEAN MODE)',
    )
    alternatives.push('MATCH(s.COMMENTS) AGAINST (? IN BOOLEAN MODE)')
  }

  return {
    join: `JOIN (${parts.join(' UNION ')}) matches ON matches.id = s.UFO_SIGHTING_ID`,
    condition: `(${alternatives.join(' OR ')})`,
    params,
  }
}

export function buildFilters(
  { filter }: SightingsArgs,
  omit?: 'shape' | 'country',
) {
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

export const toWhere = (conditions: string[]) =>
  conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''

export function filterJoins(
  filters: ReturnType<typeof buildFilters>,
  column?: string,
) {
  return [
    filters.location || column?.startsWith('l.') ? LOCATION_JOIN : '',
    filters.shape || column?.startsWith('sh.') ? SHAPE_JOIN : '',
  ].join(' ')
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

export function encodeCursor(
  sort: SightingSort,
  row: RowDataPacket,
  count?: { total: number; queryKey: string },
) {
  const value: string | null = row[SORT_KEYS[sort].field] || null
  const cursor: Cursor = { sort, value, id: row.id, ...count }
  return Buffer.from(JSON.stringify(cursor)).toString('base64')
}

export function decodeCursor(text: string, sort: SightingSort): Cursor {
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
export function afterCursor({ sort, value, id }: Cursor) {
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

export const pageSize = (first?: number | null) =>
  Math.min(Math.max(first ?? 20, 1), 100)

// The rows are fetched with one extra, which tells whether there is a next
// page and is left out of the page itself.
export function toPage(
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
export const COUNT_LIMIT = 10_000
