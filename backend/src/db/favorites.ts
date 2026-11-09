import type { RowDataPacket } from 'mysql2/promise'
import { pool } from './pool.ts'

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
