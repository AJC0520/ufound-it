import type {
  PoolConnection,
  ResultSetHeader,
  RowDataPacket,
} from 'mysql2/promise'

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
