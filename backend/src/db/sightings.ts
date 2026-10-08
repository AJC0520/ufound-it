import type { RowDataPacket } from 'mysql2/promise'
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
    s.LONGITUDE AS longitude`

// Looked up here, never built from user input, so it cannot inject SQL.
// The id breaks ties so pages stay stable when values repeat.
const ORDER_BY = {
  DATE_DESC: 's.SIGHTING_DATETIME DESC, s.UFO_SIGHTING_ID DESC',
  DATE_ASC: 's.SIGHTING_DATETIME ASC, s.UFO_SIGHTING_ID ASC',
  CITY_ASC: 'l.CITY ASC, s.UFO_SIGHTING_ID ASC',
  SHAPE_ASC: 'sh.NAME ASC, s.UFO_SIGHTING_ID ASC',
}

// MySQL gives "2005-01-01 00:30:00"; the API uses ISO 8601 without timezone.
function toNode(row: RowDataPacket) {
  return {
    ...row,
    id: String(row.id),
    datetime: row.datetime?.replace(' ', 'T') ?? null,
    datePosted: row.datePosted?.replace(' ', 'T') ?? null,
  }
}

function buildWhere({ search, filter }: SightingsArgs) {
  const conditions: string[] = []
  const params: string[] = []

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

  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''
  return { where, params }
}

// The cursor is the offset of the next row, base64 encoded.
const encodeCursor = (offset: number) =>
  Buffer.from(String(offset)).toString('base64')
const decodeCursor = (cursor: string) =>
  Number(Buffer.from(cursor, 'base64').toString()) || 0

export async function findSightings(args: SightingsArgs) {
  const first = Math.min(Math.max(args.first ?? 20, 1), 100)
  const offset = args.after ? decodeCursor(args.after) : 0
  const { where, params } = buildWhere(args)
  const orderBy = ORDER_BY[args.sort ?? 'DATE_DESC']

  const [[rows], [[count]]] = await Promise.all([
    pool.query<RowDataPacket[]>(
      `${SELECT} ${FROM} ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
      [...params, first, offset],
    ),
    pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total ${FROM} ${where}`,
      params,
    ),
  ])

  const edges = rows.map((row, i) => ({
    cursor: encodeCursor(offset + i + 1),
    node: toNode(row),
  }))

  return {
    edges,
    pageInfo: {
      hasNextPage: offset + rows.length < count.total,
      endCursor: edges.at(-1)?.cursor ?? null,
    },
    totalCount: count.total,
  }
}

export async function findSightingById(id: string) {
  const [rows] = await pool.query<RowDataPacket[]>(
    `${SELECT} ${FROM} WHERE s.UFO_SIGHTING_ID = ?`,
    [id],
  )
  return rows[0] ? toNode(rows[0]) : null
}
