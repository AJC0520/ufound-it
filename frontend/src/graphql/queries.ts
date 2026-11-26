import { gql, type TypedDocumentNode } from '@apollo/client'
import type { SightingSortEnum, UfoSighting } from '../types/ufo-sighting'

interface HealthQueryData {
  health: string
}

export interface User {
  id: string
  createdAt: string
}

export const SHAPES_QUERY: TypedDocumentNode<{ shapes: string[] }> = gql`
  query Shapes {
    shapes
  }
`

/**
 * A place search with misspelled city and country names corrected, or null.
 * Only knows the places that have sightings, so it is asked when the place
 * search finds nothing.
 */
export const PLACE_SUGGESTION_QUERY: TypedDocumentNode<
  { placeSuggestion: string | null },
  { search: string }
> = gql`
  query PlaceSuggestion($search: String!) {
    placeSuggestion(search: $search)
  }
`

/**
 * Asks the backend's placeholder health field, to check that the frontend
 * can reach it. The type parameters let useQuery know the shape of `data`.
 */
export const HEALTH_QUERY: TypedDocumentNode<HealthQueryData> = gql`
  query Health {
    health
  }
`

/**
 * Get the current authenticated user, or null if not authenticated.
 */
export const ME_QUERY: TypedDocumentNode<{ me: User | null }> = gql`
  query Me {
    me {
      id
      createdAt
    }
  }
`

/**
 * The fields of a `UfoSighting`. Every query and mutation that returns a
 * sighting spreads this, so they all fetch, and cache, the same fields.
 */
export const SIGHTING_FIELDS = gql`
  fragment SightingFields on Sighting {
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
    userSubmitted
    locationUncertain
    ownedByMe
    favoritedByMe
  }
`
/** How many sightings the profile loads at a time in each list, like the search list. */
export const PROFILE_PAGE_SIZE = 10

/** One page of the user's sightings, like SightingsQueryData without filters. */
export interface UserSightingConnection {
  edges: { cursor: string; node: UfoSighting }[]
  pageInfo: { hasNextPage: boolean; endCursor: string | null }
  totalCount: number
}

export interface ProfileQueryData {
  me: (User & { sightings: UserSightingConnection }) | null
}

/**
 * The current user and a page of their sightings, most recently submitted
 * first. "Load more" passes the previous page's `endCursor` as `after`.
 */
export const PROFILE_QUERY: TypedDocumentNode<
  ProfileQueryData,
  { first?: number; after?: string | null }
> = gql`
  query Profile($first: Int, $after: String) {
    me {
      id
      createdAt
      sightings(first: $first, after: $after) {
        edges {
          cursor
          node {
            ...SightingFields
          }
        }
        pageInfo {
          hasNextPage
          endCursor
        }
        totalCount
      }
    }
  }
  ${SIGHTING_FIELDS}
`

export interface FavoritesQueryData {
  me: (Pick<User, 'id'> & { favorites: UserSightingConnection }) | null
}

/**
 * A page of the sightings the user has saved, most recently saved first. It
 * is a query of its own, so "load more" of the favorites does not ask for
 * the user's sightings again, and the other way round.
 */
export const FAVORITES_QUERY: TypedDocumentNode<
  FavoritesQueryData,
  { first?: number; after?: string | null }
> = gql`
  query Favorites($first: Int, $after: String) {
    me {
      id
      favorites(first: $first, after: $after) {
        edges {
          cursor
          node {
            ...SightingFields
          }
        }
        pageInfo {
          hasNextPage
          endCursor
        }
        totalCount
      }
    }
  }
  ${SIGHTING_FIELDS}
`

export const ON_THIS_DAY_QUERY: TypedDocumentNode<
  { onThisDay: { count: number; sightings: UfoSighting[] } },
  { month: number; day: number }
> = gql`
  query OnThisDay($month: Int!, $day: Int!) {
    onThisDay(month: $month, day: $day) {
      count
      sightings {
        ...SightingFields
      }
    }
  }
  ${SIGHTING_FIELDS}
`

export interface SightingsQueryData {
  sightings: {
    edges: { cursor: string; node: UfoSighting }[]
    pageInfo: { hasNextPage: boolean; endCursor: string | null }
    totalCount: number
    /** True if the server stopped counting, so there are more than totalCount. */
    totalCountCapped: boolean
    /** A corrected spelling of a search that found nothing, if it finds something. */
    suggestion: string | null
  }
}

/** A part of the world in degrees, edges included. */
export interface MapBounds {
  south: number
  west: number
  north: number
  east: number
}

export interface SightingFilter {
  shape?: string[]
  country?: string[]
  dateFrom?: string
  dateTo?: string
  bounds?: MapBounds
}

export const FILTER_OPTIONS_QUERY: TypedDocumentNode<{
  shapes: string[]
  countries: string[]
}> = gql`
  query FilterOptions {
    shapes
    countries
  }
`

export interface FilterCount {
  value: string
  count: number
}

/**
 * How many sightings each shape and country would give, with the same search
 * and filters as the list. Each list leaves out its own selection. A query
 * of its own, since counting reads every match: the list does not wait for
 * it, and it only runs while a filter list is open. It has no sort,
 * so Apollo keeps it apart from the list's cached pages.
 */
export const FILTER_COUNTS_QUERY: TypedDocumentNode<
  { sightings: { shapeCounts: FilterCount[]; countryCounts: FilterCount[] } },
  { search?: string; filter?: SightingFilter }
> = gql`
  query FilterCounts($search: String, $filter: SightingFilter) {
    sightings(search: $search, filter: $filter, first: 1) {
      shapeCounts {
        value
        count
      }
      countryCounts {
        value
        count
      }
    }
  }
`

export interface SightingsQueryVariables {
  search?: string
  filter?: SightingFilter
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
    $filter: SightingFilter
    $sort: SightingSort
    $first: Int
    $after: String
  ) {
    sightings(
      search: $search
      filter: $filter
      sort: $sort
      first: $first
      after: $after
    ) {
      edges {
        cursor
        node {
          ...SightingFields
        }
      }
      pageInfo {
        hasNextPage
        endCursor
      }
      totalCount
      totalCountCapped
      suggestion
    }
  }
  ${SIGHTING_FIELDS}
`

export interface SightingCluster {
  latitude: number
  longitude: number
  count: number
  /** One of the sightings in it. If `count` is 1, it is the sighting. */
  sightingId: string
  /**
   * The place with the most sightings in the group, in the country most of
   * them are in, when available.
   */
  city: string | null
  state: string | null
  country: string | null
  /** All at the same position, so zooming in can never split the group. */
  exact: boolean
}

export interface SightingClustersVariables {
  search?: string
  filter?: SightingFilter
  zoom: number
  bounds?: MapBounds
}

/**
 * The sightings that match, grouped by position for the map. The server does
 * the grouping, so the map downloads a few hundred points, not every sighting.
 */
export const SIGHTING_CLUSTERS_QUERY: TypedDocumentNode<
  { sightingClusters: SightingCluster[] },
  SightingClustersVariables
> = gql`
  query SightingClusters(
    $search: String
    $filter: SightingFilter
    $zoom: Int!
    $bounds: MapBounds
  ) {
    sightingClusters(
      search: $search
      filter: $filter
      zoom: $zoom
      bounds: $bounds
    ) {
      latitude
      longitude
      count
      sightingId
      city
      state
      country
      exact
    }
  }
`

interface SightingQueryData {
  /** Null if no sighting has the id. */
  sighting: UfoSighting | null
}

export type SightingPreview = Pick<
  UfoSighting,
  'id' | 'datetime' | 'city' | 'state' | 'country' | 'shape' | 'comments'
>

/**
 * The few fields the map's preview of a single sighting shows. Asked for
 * only once a sighting is hovered, tapped or focused, never for the rest.
 */
export const SIGHTING_PREVIEW_QUERY: TypedDocumentNode<
  { sighting: SightingPreview | null },
  { id: string }
> = gql`
  query SightingPreview($id: ID!) {
    sighting(id: $id) {
      id
      datetime
      city
      state
      country
      shape
      comments
    }
  }
`

/** A single sighting by id, for the detail page. */
export const SIGHTING_QUERY: TypedDocumentNode<
  SightingQueryData,
  { id: string }
> = gql`
  query Sighting($id: ID!) {
    sighting(id: $id) {
      ...SightingFields
    }
  }
  ${SIGHTING_FIELDS}
`
