import { gql, type TypedDocumentNode } from '@apollo/client'
import type { UfoSighting } from '../types/ufo-sighting'
import { SIGHTING_FIELDS } from './queries'

export interface User {
  id: string
  username: string
  email: string | null
  createdAt: string
}

/**
 * Payload returned by createAnonymousUser mutation.
 */
export interface CreateAnonymousUserPayload {
  user: User
  key: string
}

/**
 * Creates an anonymous user and returns a one-time key.
 * The key should be saved to localStorage and sent with every request.
 */
export const CREATE_ANONYMOUS_USER_MUTATION: TypedDocumentNode<
  { createAnonymousUser: CreateAnonymousUserPayload },
  Record<string, never>
> = gql`
  mutation CreateAnonymousUser {
    createAnonymousUser {
      user {
        id
        username
        email
        createdAt
      }
      key
    }
  }
`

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

interface CreateSightingData {
  createSighting: UfoSighting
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
      ...SightingFields
    }
  }
  ${SIGHTING_FIELDS}
`

export const UPDATE_SIGHTING_MUTATION: TypedDocumentNode<
  { updateSighting: UfoSighting },
  { id: string; input: CreateSightingInput }
> = gql`
  mutation UpdateSighting($id: ID!, $input: CreateSightingInput!) {
    updateSighting(id: $id, input: $input) {
      ...SightingFields
    }
  }
  ${SIGHTING_FIELDS}
`

/**
 * Saves or removes a favorite. Only the fields that change are asked for, so
 * the answer updates the sighting wherever the cache holds it, and an
 * optimistic response can be written out in full.
 */
type FavoriteResult = Pick<UfoSighting, 'id' | 'favoritedByMe'> & {
  __typename: 'Sighting'
}

export const FAVORITE_SIGHTING_MUTATION: TypedDocumentNode<
  { favoriteSighting: FavoriteResult },
  { id: string }
> = gql`
  mutation FavoriteSighting($id: ID!) {
    favoriteSighting(id: $id) {
      id
      favoritedByMe
    }
  }
`

export const UNFAVORITE_SIGHTING_MUTATION: TypedDocumentNode<
  { unfavoriteSighting: FavoriteResult },
  { id: string }
> = gql`
  mutation UnfavoriteSighting($id: ID!) {
    unfavoriteSighting(id: $id) {
      id
      favoritedByMe
    }
  }
`

export const DELETE_SIGHTING_MUTATION: TypedDocumentNode<
  { deleteSighting: string },
  { id: string }
> = gql`
  mutation DeleteSighting($id: ID!) {
    deleteSighting(id: $id)
  }
`
