import { GraphQLError } from 'graphql'
import type {
  PoolConnection,
  ResultSetHeader,
  RowDataPacket,
} from 'mysql2/promise'
import type { NewSighting } from '../validate-sighting.ts'
import { findOrCreateLocation } from './locations.ts'
import { clearOnThisDayCache } from './on-this-day.ts'
import { pool } from './pool.ts'
import { clearClusterCache } from './sighting-clusters.ts'
import { clearSightingsFacetCache } from './sighting-search.ts'
import { FROM, SELECT, toNode } from './sighting-sql.ts'

async function findOrCreateReferences(
  connection: PoolConnection,
  sighting: NewSighting,
) {
  const locationId = await findOrCreateLocation(
    connection,
    sighting.city,
    sighting.state,
    sighting.country,
  )

  const [shape] = await connection.query<ResultSetHeader>(
    `INSERT INTO SHAPES (NAME) VALUES (?)
       ON DUPLICATE KEY UPDATE SHAPE_ID = LAST_INSERT_ID(SHAPE_ID)`,
    [sighting.shape],
  )

  return { locationId, shapeId: shape.insertId }
}

export async function insertSighting(sighting: NewSighting, userId: number) {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const { locationId, shapeId } = await findOrCreateReferences(
      connection,
      sighting,
    )

    const [inserted] = await connection.query<ResultSetHeader>(
      `INSERT INTO UFO_SIGHTINGS (SIGHTING_DATETIME, LOCATION_ID, SHAPE_ID,
         DURATION_SECONDS, COMMENTS, DATE_POSTED, LATITUDE, LONGITUDE,
         IS_USER_SUBMITTED, CREATED_BY_USER_ID)
       VALUES (?, ?, ?, ?, ?, NOW(), ?, ?, TRUE, ?)`,
      [
        sighting.datetime,
        locationId,
        shapeId,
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
    // A new sighting may belong to any date's answer, or to a map group.
    clearOnThisDayCache()
    clearClusterCache()
    clearSightingsFacetCache()
    return toNode(rows[0])
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

export async function deleteSightingById(id: string, userId: number) {
  const [result] = await pool.query<ResultSetHeader>(
    'DELETE FROM UFO_SIGHTINGS WHERE UFO_SIGHTING_ID = ? AND CREATED_BY_USER_ID = ?',
    [id, userId],
  )
  if (result.affectedRows !== 1) {
    throw new GraphQLError('You can only delete your own sightings.', {
      extensions: { code: 'FORBIDDEN' },
    })
  }
  clearOnThisDayCache()
  clearClusterCache()
  clearSightingsFacetCache()
  return id
}

export async function updateSightingById(
  id: string,
  sighting: NewSighting,
  userId: number,
) {
  const connection = await pool.getConnection()
  try {
    await connection.beginTransaction()
    const [owned] = await connection.query<RowDataPacket[]>(
      'SELECT UFO_SIGHTING_ID FROM UFO_SIGHTINGS WHERE UFO_SIGHTING_ID = ? AND CREATED_BY_USER_ID = ? FOR UPDATE',
      [id, userId],
    )
    if (owned.length === 0) {
      throw new GraphQLError('You can only edit your own sightings.', {
        extensions: { code: 'FORBIDDEN' },
      })
    }
    const { locationId, shapeId } = await findOrCreateReferences(
      connection,
      sighting,
    )
    await connection.query<ResultSetHeader>(
      `UPDATE UFO_SIGHTINGS SET SIGHTING_DATETIME = ?, LOCATION_ID = ?, SHAPE_ID = ?,
       DURATION_SECONDS = ?, COMMENTS = ?, LATITUDE = ?, LONGITUDE = ?
       WHERE UFO_SIGHTING_ID = ? AND CREATED_BY_USER_ID = ?`,
      [
        sighting.datetime,
        locationId,
        shapeId,
        sighting.durationSeconds,
        sighting.comments,
        sighting.latitude,
        sighting.longitude,
        id,
        userId,
      ],
    )
    const [rows] = await connection.query<RowDataPacket[]>(
      `${SELECT} ${FROM} WHERE s.UFO_SIGHTING_ID = ?`,
      [id],
    )
    await connection.commit()
    // The sighting may have moved to another map group, date or filter.
    clearOnThisDayCache()
    clearClusterCache()
    clearSightingsFacetCache()
    return toNode(rows[0])
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}
