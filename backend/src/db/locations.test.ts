import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { after, describe, it } from 'node:test'
import type { RowDataPacket } from 'mysql2/promise'
import { pool } from './pool.ts'
import { findOrCreateLocation } from './sightings.ts'

// Runs against the real database, since only MySQL's unique key can show
// whether concurrent inserts end up as one row. It writes one test location
// and deletes it again. Skips itself when no database is configured, which
// keeps `npm run test` working without MySQL (and in CI). To run it:
//  npx tsx --env-file=.env --test src/db/locations.test.ts
const hasDatabase = Boolean(process.env.DB_NAME)

/**
 * Creates the location from several connections at once, each in its own
 * transaction like a submission, and returns the ids they got.
 */
async function createConcurrently(
  city: string,
  state: string | null,
  country: string | null,
  requests: number,
) {
  const connections = await Promise.all(
    Array.from({ length: requests }, () => pool.getConnection()),
  )
  try {
    await Promise.all(connections.map((c) => c.beginTransaction()))
    // Every transaction runs its SELECT before any insert is committed, so
    // none of them finds the location and all of them try to insert it.
    return await Promise.all(
      connections.map(async (connection) => {
        const id = await findOrCreateLocation(connection, city, state, country)
        await connection.commit()
        return id
      }),
    )
  } finally {
    connections.forEach((connection) => connection.release())
  }
}

describe(
  'findOrCreateLocation with the real database',
  { skip: !hasDatabase },
  () => {
    after(() => pool.end())

    it('makes one location when concurrent requests have no state', async () => {
      // A unique city, so the test never touches a real location.
      const city = `test-location-${randomUUID()}`
      try {
        const ids = await createConcurrently(city, null, 'us', 5)

        const [rows] = await pool.query<RowDataPacket[]>(
          'SELECT LOCATION_ID FROM LOCATIONS WHERE CITY = ?',
          [city],
        )
        assert.equal(rows.length, 1)
        assert.deepEqual(new Set(ids), new Set([rows[0].LOCATION_ID]))
      } finally {
        await pool.query('DELETE FROM LOCATIONS WHERE CITY = ?', [city])
      }
    })
  },
)
