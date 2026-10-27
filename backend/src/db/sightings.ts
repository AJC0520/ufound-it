import { GraphQLError } from 'graphql'
import type { ResultSetHeader, RowDataPacket } from 'mysql2/promise'
import type { NewSighting } from '../validate-sighting.ts'
import { pool } from './pool.ts'

export interface SightingsArgs {
  search?: string | null
  filter?: {
    shape?: string | null
    country?: string | null
    state?: string | null
    dateFrom?: string | null
    dateTo?: string | null
  } | null
  sort?: keyof typeof ORDER_BY | null
  first?: number | null
  after?: string | null
}

const FROM = `
  FROM UFO_SIGHTINGS s
  LEFT JOIN LOCATIONS l ON l.LOCATION_ID = s.LOCATION_ID
  LEFT JOIN SHAPES sh ON sh.SHAPE_ID = s.SHAPE_ID`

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
    s.IS_USER_SUBMITTED AS userSubmitted`

// Looked up here, never built from user input, so it cannot inject SQL.
// The id breaks ties so pages stay stable when values repeat.
const ORDER_BY = {
  DATE_DESC: 's.SIGHTING_DATETIME DESC, s.UFO_SIGHTING_ID DESC',
  DATE_ASC: 's.SIGHTING_DATETIME ASC, s.UFO_SIGHTING_ID ASC',
  CITY_ASC: "NULLIF(l.CITY, '') IS NULL, l.CITY ASC, s.UFO_SIGHTING_ID ASC",
  SHAPE_ASC: "NULLIF(sh.NAME, '') IS NULL, sh.NAME ASC, s.UFO_SIGHTING_ID ASC",
}

type SightingSort = keyof typeof ORDER_BY

// The column each sort pages on. Dates are always set, so the date sorts
// stay a plain column the index can serve.
const SORT_KEYS: Record<
  SightingSort,
  {
    column: string
    field: 'datetime' | 'city' | 'shape'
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
  }
}

function buildFilters({ search, filter }: SightingsArgs) {
  const conditions: string[] = []
  const params: (string | number)[] = []

  // The columns use case-insensitive collations, so LIKE ignores case.
  if (search?.trim()) {
    const pattern = `%${search.trim()}%`
    conditions.push('(l.CITY LIKE ? OR sh.NAME LIKE ? OR s.COMMENTS LIKE ?)')
    params.push(pattern, pattern, pattern)
  }
  if (filter?.shape) {
    conditions.push('sh.NAME = ?')
    params.push(filter.shape)
  }
  if (filter?.country) {
    conditions.push('l.COUNTRY = ?')
    params.push(filter.country)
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

export async function findSightings(args: SightingsArgs) {
  const first = Math.min(Math.max(args.first ?? 20, 1), 100)
  const sort = args.sort ?? 'DATE_DESC'
  const filters = buildFilters(args)

  const conditions = [...filters.conditions]
  const params = [...filters.params]
  if (args.after) {
    const after = afterCursor(decodeCursor(args.after, sort))
    conditions.push(after.condition)
    params.push(...after.params)
  }

  // One extra row tells whether there is a next page.
  const [[rows], [[count]]] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `${SELECT} ${FROM} ${toWhere(conditions)} ORDER BY ${ORDER_BY[sort]} LIMIT ?`,
      [...params, first + 1],
    ),
    // The total covers every page, so no cursor.
    pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total ${FROM} ${toWhere(filters.conditions)}`,
      filters.params,
    ),
  ])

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
    totalCount: count.total,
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

export async function findShapes(): Promise<string[]> {
  const [rows] = await pool.query<(RowDataPacket & { value: string })[]>(
    'SELECT DISTINCT NAME AS value FROM SHAPES WHERE NAME IS NOT NULL ORDER BY NAME ASC',
  )
  return rows.map((row) => row.value)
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
export async function insertSighting(sighting: NewSighting) {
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
         IS_USER_SUBMITTED)
       VALUES (?, ?, ?, ?, ?, NOW(), ?, ?, TRUE)`,
      [
        sighting.datetime,
        locationId,
        shape.insertId,
        sighting.durationSeconds,
        sighting.comments,
        sighting.latitude,
        sighting.longitude,
      ],
    )

    const [rows] = await connection.query<RowDataPacket[]>(
      `${SELECT} ${FROM} WHERE s.UFO_SIGHTING_ID = ?`,
      [inserted.insertId],
    )
    await connection.commit()
    return toNode(rows[0])
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}
