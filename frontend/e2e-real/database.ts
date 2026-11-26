import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parseEnv } from 'node:util'
import mysql, { type RowDataPacket } from 'mysql2/promise'

// The report test creates an anonymous user, which no API can delete, so
// the tests remove it straight from the database. They read the same
// settings as the backend, from backend/.env, or from E2E_DB_ENV_FILE (CI
// copies the VM's settings there, see docs/ci-cd.md).
const envFile =
  process.env.E2E_DB_ENV_FILE ??
  path.resolve(import.meta.dirname, '../../backend/.env')

const settings = existsSync(envFile)
  ? parseEnv(readFileSync(envFile, 'utf8'))
  : {}

export const hasDatabase = Boolean(settings.DB_NAME)

async function query<T extends RowDataPacket>(sql: string, values: unknown[]) {
  const connection = await mysql.createConnection({
    host: settings.DB_HOST ?? 'localhost',
    port: Number(settings.DB_PORT ?? 3306),
    user: settings.DB_USER,
    password: settings.DB_PASSWORD,
    database: settings.DB_NAME,
  })
  try {
    const [rows] = await connection.query<T[]>(sql, values)
    return rows
  } finally {
    await connection.end()
  }
}

// Like the backend's hashKey in backend/src/db/users.ts, which stores only
// the hash of a user's key.
function hashKey(key: string) {
  return createHash('sha256').update(key).digest('hex')
}

/** How many sightings the user with this key has, deleted ones not counted. */
export async function countSightingsOf(key: string) {
  const [row] = await query<RowDataPacket>(
    `SELECT COUNT(*) AS count FROM UFO_SIGHTINGS s
       JOIN USERS u ON u.USER_ID = s.CREATED_BY_USER_ID
       WHERE u.KEY_HASH = ?`,
    [hashKey(key)],
  )
  return Number(row.count)
}

/** How many locations have one of these cities, in this country. */
export async function countLocations(cities: string[], country: string) {
  const [row] = await query<RowDataPacket>(
    'SELECT COUNT(*) AS count FROM LOCATIONS WHERE CITY IN (?) AND COUNTRY = ?',
    [cities, country],
  )
  return Number(row.count)
}

/**
 * Deletes the user with this key, and any sightings a failed test left.
 * The sightings go first, since deleting the user would only set their
 * creator to NULL and leave them on the site. Favorites go with the user.
 * Returns whether the user is gone.
 */
export async function deleteUser(key: string) {
  const keyHash = hashKey(key)
  await query(
    `DELETE s FROM UFO_SIGHTINGS s
       JOIN USERS u ON u.USER_ID = s.CREATED_BY_USER_ID
       WHERE u.KEY_HASH = ?`,
    [keyHash],
  )
  await query('DELETE FROM USERS WHERE KEY_HASH = ?', [keyHash])
  const left = await query<RowDataPacket>(
    'SELECT USER_ID FROM USERS WHERE KEY_HASH = ?',
    [keyHash],
  )
  return left.length === 0
}
