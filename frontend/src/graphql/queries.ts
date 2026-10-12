import { gql, type TypedDocumentNode } from '@apollo/client'
import type { SightingSortEnum, UfoSighting } from '../types/ufo-sighting'

interface HealthQueryData {
  health: string
}

/**
 * Asks the backend's placeholder health field, to check that the frontend
 * can reach it. The type parameters let useQuery know the shape of `data`.
 */
export const HEALTH_QUERY: TypedDocumentNode<HealthQueryData> = gql`
  query Health {
    health
  }
`

export interface SightingsQueryData {
  sightings: {
    edges: { cursor: string; node: UfoSighting }[]
    pageInfo: { hasNextPage: boolean; endCursor: string | null }
    totalCount: number
  }
}

export interface SightingsQueryVariables {
  search?: string
  sort?: SightingSortEnum
  first?: number
  /** The `endCursor` of the previous page, to fetch the next one. */
  after?: string | null
}

/**
 * One page of sightings matching the search, sorted on the server.
 * `totalCount` covers all pages, so the UI can show the number of matches
 * while only downloading the sightings it displays.
 */
export const SIGHTINGS_QUERY: TypedDocumentNode<
  SightingsQueryData,
  SightingsQueryVariables
> = gql`
  query Sightings(
    $search: String
    $sort: SightingSort
    $first: Int
    $after: String
  ) {
    sightings(search: $search, sort: $sort, first: $first, after: $after) {
      edges {
        cursor
        node {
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
      pageInfo {
        hasNextPage
        endCursor
      }
      totalCount
    }
  }
`

interface SightingQueryData {
  /** Null if no sighting has the id. */
  sighting: UfoSighting | null
}

/** A single sighting by id, for the detail page. */
export const SIGHTING_QUERY: TypedDocumentNode<
  SightingQueryData,
  { id: string }
> = gql`
  query Sighting($id: ID!) {
    sighting(id: $id) {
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
