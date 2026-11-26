import { GraphQLError } from 'graphql'
import type { RowDataPacket } from 'mysql2/promise'
import { pool } from './pool.ts'
import { FROM, SELECT, toNode } from './sighting-sql.ts'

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
