import { GraphQLError } from 'graphql'
import type { NewSighting } from '../validate-sighting.ts'

/** A row as returned to GraphQL. Mirrors the `Sighting` type in schema.ts. */
export interface Sighting {
  id: string
  datetime: string | null
  city: string | null
  state: string | null
  country: string | null
  shape: string | null
  durationSeconds: number | null
  comments: string | null
  datePosted: string | null
  latitude: number | null
  longitude: number | null
  userSubmitted: boolean
}

/**
 * Stores a validated sighting with IS_USER_SUBMITTED = TRUE and returns it.
 *
 * TODO(#31): the backend has no MySQL connection yet. Once the DB layer
 * exists this should, in one transaction, find or create the LOCATIONS and
 * SHAPES rows, insert into UFO_SIGHTINGS with DATE_POSTED = NOW() and
 * IS_USER_SUBMITTED = TRUE, and return the new row.
 */
export async function insertSighting(sighting: NewSighting): Promise<Sighting> {
  void sighting
  throw new GraphQLError('Saving sightings is not available yet.', {
    extensions: { code: 'NOT_IMPLEMENTED' },
  })
}
