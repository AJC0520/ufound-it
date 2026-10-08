import { gql, type TypedDocumentNode } from '@apollo/client'

/** Matches `CreateSightingInput` in backend/src/schema.ts. */
export interface CreateSightingInput {
  /** Local time without timezone, as a datetime-local input gives it. */
  datetime: string
  city: string
  state: string | null
  country: string
  shape: string
  durationSeconds: number
  comments: string
  latitude: number
  longitude: number
}

export interface CreatedSighting {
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
}

interface CreateSightingData {
  createSighting: CreatedSighting
}

interface CreateSightingVariables {
  input: CreateSightingInput
}

/** One entry of `extensions.fieldErrors` on a BAD_USER_INPUT error. */
export interface SightingFieldError {
  field: keyof CreateSightingInput
  message: string
}

/**
 * Stores a user-submitted sighting. The server validates the input again
 * and rejects it with BAD_USER_INPUT and `fieldErrors` if anything is off.
 */
export const CREATE_SIGHTING_MUTATION: TypedDocumentNode<
  CreateSightingData,
  CreateSightingVariables
> = gql`
  mutation CreateSighting($input: CreateSightingInput!) {
    createSighting(input: $input) {
      id
      datetime
      city
      state
      country
      shape
      durationSeconds
      comments
      datePosted
      latitude
      longitude
    }
  }
`
