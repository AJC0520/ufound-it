import { GraphQLError } from 'graphql'
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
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
  } | null
  sort?: keyof typeof ORDER_BY | null
  first?: number | null
  after?: string | null
}

const JOINS = `
  LEFT JOIN LOCATIONS l ON l.LOCATION_ID = s.LOCATION_ID
  LEFT JOIN SHAPES sh ON sh.SHAPE_ID = s.SHAPE_ID`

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
function searchSql(search: string) {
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

function buildFilters(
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

  return { conditions, params }
}

const toWhere = (conditions: string[]) =>
  conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''

function facetQuery(
  column: 'sh.NAME' | 'l.COUNTRY',
  search: ReturnType<typeof searchSql> | null,
  filters: ReturnType<typeof buildFilters>,
) {
  return {
    sql: `SELECT ${column} AS value, COUNT(*) AS count ${FROM}
      ${search?.join ?? ''}
      ${toWhere([...filters.conditions, `${column} IS NOT NULL`])}
      GROUP BY ${column} ORDER BY ${column} ASC`,
    params: [...(search?.params ?? []), ...filters.params],
  }
}

// The last row of a page, so the next page can seek past it instead of
// skipping rows with OFFSET. `value` is null for a missing city or shape.
interface Cursor {
  sort: SightingSort
  value: string | null
  id: number
}

function encodeCursor(sort: SightingSort, row: RowDataPacket) {
  const value: string | null = row[SORT_KEYS[sort].field] || null
  const cursor: Cursor = { sort, value, id: row.id }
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
    !Number.isSafeInteger(cursor.id)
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

// Counting every match would take longer the more there are, so the count
// stops here and the API reports that there are more.
const COUNT_LIMIT = 10_000

export async function findSightings(args: SightingsArgs) {
  const first = Math.min(Math.max(args.first ?? 20, 1), 100)
  const sort = args.sort ?? 'DATE_DESC'
  const search = args.search?.trim() ? searchSql(args.search) : null
  const filters = buildFilters(args)
  const cursor = args.after ? decodeCursor(args.after, sort) : null

  // The total covers every page, so it ignores the cursor.
  const shapeFacet = facetQuery(
    'sh.NAME',
    search,
    buildFilters(args, 'shape'),
  )
  const countryFacet = facetQuery(
    'l.COUNTRY',
    search,
    buildFilters(args, 'country'),
  )
  const [countResult, shapeResult, countryResult] = await Promise.all([
    pool.query<(RowDataPacket & { total: number })[]>(
      `SELECT COUNT(*) AS total FROM (
         SELECT 1 FROM UFO_SIGHTINGS s ${search?.join ?? ''} ${JOINS}
         ${toWhere(filters.conditions)} LIMIT ?) counted`,
      [...(search?.params ?? []), ...filters.params, COUNT_LIMIT + 1],
    ),
    pool.query<(RowDataPacket & { value: string; count: number })[]>(
      shapeFacet.sql,
      shapeFacet.params,
    ),
    pool.query<(RowDataPacket & { value: string; count: number })[]>(
      countryFacet.sql,
      countryFacet.params,
    ),
  ])
  const total = countResult[0][0]?.total ?? 0
  const shapeCounts = shapeResult[0]
  const countryCounts = countryResult[0]
  const capped = total > COUNT_LIMIT

  // With many matches, the date sorts read in date order and stop after a
  // page. City and shape cannot be read in order, so they use the join.
  let from = FROM
  const conditions: string[] = []
  const params: (string | number)[] = []
  if (search && capped && !SORT_KEYS[sort].missingLast) {
    conditions.push(search.condition)
    params.push(...search.params)
  } else if (search) {
    from = `FROM UFO_SIGHTINGS s ${search.join} ${JOINS}`
    params.push(...search.params)
  }
  conditions.push(...filters.conditions)
  params.push(...filters.params)

  if (cursor) {
    const after = afterCursor(cursor)
    conditions.push(after.condition)
    params.push(...after.params)
  }

  // One extra row tells whether there is a next page.
  const [rows] = await pool.query<RowDataPacket[]>(
    `${SELECT} ${from} ${toWhere(conditions)} ORDER BY ${ORDER_BY[sort]} LIMIT ?`,
    [...params, first + 1],
  )

  const edges = rows.slice(0, first).map((row) => ({
    cursor: encodeCursor(sort, row),
    node: toNode(row),
  }))

  return {
    edges,
    pageInfo: {
      hasNextPage: rows.length > first,
      endCursor: edges.at(-1)?.cursor ?? null,
    },
    totalCount: Math.min(total, COUNT_LIMIT),
    totalCountCapped: capped,
    shapeCounts: shapeCounts.map((row) => ({
      value: row.value,
      count: Number(row.count),
    })),
    countryCounts: countryCounts.map((row) => ({
      value: row.value,
      count: Number(row.count),
    })),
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

export async function findSightingsByUserId(userId: number) {
  const [rows] = await pool.query<RowDataPacket[]>(
    `${SELECT} ${FROM} WHERE s.CREATED_BY_USER_ID = ?
     ORDER BY s.DATE_POSTED DESC, s.UFO_SIGHTING_ID DESC`,
    [userId],
  )
  return rows.map(toNode)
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
 * Stores a validated user-submitted sighting and returns it as the API
 * shows it. Runs in one transaction so a failed insert does not leave a
 * new location or shape behind without a sighting.
 */
export async function insertSighting(sighting: NewSighting, userId: number) {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()

    // Matches the import script: STATE and COUNTRY can be NULL, and the
    // unique key does not treat NULLs as equal, so look up with <=> first.
    const [locations] = await connection.query<RowDataPacket[]>(
      `SELECT LOCATION_ID FROM LOCATIONS
       WHERE CITY = ? AND STATE <=> ? AND COUNTRY <=> ? LIMIT 1`,
      [sighting.city, sighting.state, sighting.country],
    )
    let locationId: number = locations[0]?.LOCATION_ID
    if (locationId === undefined) {
      // LAST_INSERT_ID(col) makes insertId the existing id if another
      // request created the same location in the meantime.
      const [created] = await connection.query<ResultSetHeader>(
        `INSERT INTO LOCATIONS (CITY, STATE, COUNTRY) VALUES (?, ?, ?)
         ON DUPLICATE KEY UPDATE LOCATION_ID = LAST_INSERT_ID(LOCATION_ID)`,
        [sighting.city, sighting.state, sighting.country],
      )
      locationId = created.insertId
    }

    const [shape] = await connection.query<ResultSetHeader>(
      `INSERT INTO SHAPES (NAME) VALUES (?)
       ON DUPLICATE KEY UPDATE SHAPE_ID = LAST_INSERT_ID(SHAPE_ID)`,
      [sighting.shape],
    )

    const [inserted] = await connection.query<ResultSetHeader>(
      `INSERT INTO UFO_SIGHTINGS (SIGHTING_DATETIME, LOCATION_ID, SHAPE_ID,
         DURATION_SECONDS, COMMENTS, DATE_POSTED, LATITUDE, LONGITUDE,
         IS_USER_SUBMITTED, CREATED_BY_USER_ID)
       VALUES (?, ?, ?, ?, ?, NOW(), ?, ?, TRUE, ?)`,
      [
        sighting.datetime,
        locationId,
        shape.insertId,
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
    // A new sighting may belong to any date's answer.
    clearOnThisDayCache()
    return toNode(rows[0])
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}
