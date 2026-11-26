import { GraphQLError } from 'graphql'
import type { RowDataPacket } from 'mysql2/promise'
import { pool } from './pool.ts'
import { JOINS, SELECT, pageSize, toPage, toWhere } from './sighting-sql.ts'

/**
 * Saves a sighting as a favorite of the user. Saving it again changes
 * nothing, and keeps the time it was first saved. The caller has checked
 * that the sighting exists.
 */
export async function addFavorite(userId: number, sightingId: string) {
  await pool.query(
    `INSERT INTO FAVORITES (USER_ID, UFO_SIGHTING_ID) VALUES (?, ?)
     ON DUPLICATE KEY UPDATE USER_ID = USER_ID`,
    [userId, sightingId],
  )
}

/** Removes a favorite. It is no error if it was not one. */
export async function removeFavorite(userId: number, sightingId: string) {
  await pool.query(
    'DELETE FROM FAVORITES WHERE USER_ID = ? AND UFO_SIGHTING_ID = ?',
    [userId, sightingId],
  )
}

/** Which of the sightings the user has saved, as a set of ids. */
async function findFavoritedIds(userId: number, sightingIds: string[]) {
  const [rows] = await pool.query<(RowDataPacket & { id: number })[]>(
    `SELECT UFO_SIGHTING_ID AS id FROM FAVORITES
     WHERE USER_ID = ? AND UFO_SIGHTING_ID IN (?)`,
    [userId, sightingIds],
  )
  return new Set(rows.map((row) => String(row.id)))
}

export type FavoriteChecker = (sightingId: string) => Promise<boolean>

/**
 * Answers whether the user has saved a sighting, for one request. A page of
 * results asks once for each of its sightings, which would be one query for
 * each. The questions asked while the response is being built are collected
 * and answered with a single query instead. Without a user nothing is
 * saved, so the database is not asked at all.
 */
export function createFavoriteChecker(userId: number | null): FavoriteChecker {
  type Waiting = {
    resolve: (favorited: boolean) => void
    reject: (error: unknown) => void
  }
  let batch: Map<string, Waiting[]> | null = null

  return (sightingId) => {
    if (userId === null) return Promise.resolve(false)

    return new Promise((resolve, reject) => {
      if (!batch) {
        const current = new Map<string, Waiting[]>()
        batch = current
        // After the sightings of the response have all been visited.
        queueMicrotask(async () => {
          batch = null
          try {
            const favorited = await findFavoritedIds(userId, [
              ...current.keys(),
            ])
            for (const [id, waiting] of current) {
              for (const { resolve } of waiting) resolve(favorited.has(id))
            }
          } catch (error) {
            for (const waiting of current.values()) {
              for (const { reject } of waiting) reject(error)
            }
          }
        })
      }
      const waiting = batch.get(sightingId) ?? []
      waiting.push({ resolve, reject })
      batch.set(sightingId, waiting)
    })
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
