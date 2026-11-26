import { unwrapResolverError } from '@apollo/server/errors'
import {
  GraphQLError,
  Kind,
  type GraphQLFormattedError,
  type GraphQLResolveInfo,
} from 'graphql'
import {
  addFavorite,
  createFavoriteChecker,
  findFavoriteSightings,
  removeFavorite,
  type FavoriteChecker,
} from './db/favorites.ts'
import { findOnThisDay } from './db/on-this-day.ts'
import { correctPlaceSpelling } from './db/search-words.ts'
import {
  findSightingClusters,
  type ClustersArgs,
} from './db/sighting-clusters.ts'
import {
  findCountries,
  findShapes,
  findSightingById,
  findSightings,
  findSightingsByUserId,
  type SightingsArgs,
} from './db/sighting-search.ts'
import {
  deleteSightingById,
  insertSighting,
  updateSightingById,
} from './db/sighting-writes.ts'
import { createAnonymousUser, type User } from './db/users.ts'
import { enforceRateLimit, rateLimits } from './rate-limit.ts'
import {
  validateCreateSighting,
  type CreateSightingInput,
} from './validate-sighting.ts'

export const typeDefs = `#graphql
  "A single UFO sighting report."
  type Sighting {
    id: ID!
    "Local time where it was seen, no timezone, e.g. 2005-01-01T00:30:00."
    datetime: String
    city: String
    state: String
    country: String
    shape: String
    durationSeconds: Int
    comments: String
    datePosted: String
    latitude: Float
    longitude: Float
    "True if a user submitted it through the app, false if it is from the NUFORC dataset."
    userSubmitted: Boolean!
    """
    True if the city names another country than \`country\`, e.g.
    "demming (canada)" in the United States. Usually the dataset placed it
    in a same-named town elsewhere, so the country and position may be wrong.
    """
    locationUncertain: Boolean!
    "True if the current anonymous user submitted this sighting."
    ownedByMe: Boolean!
    "True if the current anonymous user has saved this sighting as a favorite. False without a user key."
    favoritedByMe: Boolean!
  }

  "An anonymous user (created by createAnonymousUser)."
  type User {
    id: ID!
    "ISO 8601 timestamp when the user was created."
    createdAt: String!
    """
    A page of this user's submitted sightings, most recently submitted first.
    \`first\` is limited to 1-100.
    """
    sightings(first: Int = 20, after: String): UserSightingConnection!
    """
    A page of the sightings this user has saved, most recently saved first.
    \`first\` is limited to 1-100.
    """
    favorites(first: Int = 20, after: String): UserSightingConnection!
  }

  "A page of a user's sightings or favorites. It has no filters, so no filter counts."
  type UserSightingConnection {
    edges: [SightingEdge!]!
    pageInfo: PageInfo!
    "Number of sightings across all pages."
    totalCount: Int!
  }

  enum SightingSort {
    DATE_DESC
    DATE_ASC
    "Most recently submitted first, by datePosted."
    POSTED_DESC
    CITY_ASC
    SHAPE_ASC
  }

  "All fields are optional and combined with AND. Multiple shapes or countries are combined with OR."
  input SightingFilter {
    shape: [String!]
    country: [String!]
    state: String
    "ISO 8601 date, inclusive."
    dateFrom: String
    "ISO 8601 date, inclusive."
    dateTo: String
    "Only sightings inside this part of the world, edges included."
    bounds: MapBounds
  }

  type SightingEdge {
    "Opaque. Pass it as \`after\` to get the next page."
    cursor: String!
    node: Sighting!
  }

  type PageInfo {
    hasNextPage: Boolean!
    endCursor: String
  }

  type SightingConnection {
    edges: [SightingEdge!]!
    pageInfo: PageInfo!
    "Counts by shape, respecting search and all filters except shape."
    shapeCounts: [FilterCount!]!
    "Counts by country, respecting search and all filters except country."
    countryCounts: [FilterCount!]!
    "Number of matches across all pages, counted up to 10000."
    totalCount: Int!
    "True if there are more than 10000 matches, so totalCount is a lower bound."
    totalCountCapped: Boolean!
    """
    When the search found nothing, the search with misspelled places and
    shapes corrected, if that finds something, e.g. "trondheim" for
    "tronheim". Otherwise null.
    """
    suggestion: String
  }

  "The number of matching sightings for a filter option."
  type FilterCount {
    value: String!
    count: Int!
  }

  "A new sighting from a user. Validated on the server, see createSighting."
  input CreateSightingInput {
    "Local time where it was seen, no timezone, e.g. 2005-01-01T00:30. Not in the future."
    datetime: String!
    city: String!
    "Only for country us."
    state: String
    "Lowercase ISO 3166-1 alpha-2 code, e.g. no."
    country: String!
    "One of the values the shapes query returns."
    shape: String!
    "1 to 31536000 (one year)."
    durationSeconds: Int!
    "1-2000 characters."
    comments: String!
    "-90 to 90."
    latitude: Float!
    "-180 to 180."
    longitude: Float!
  }

  "The sightings on a day of the year, in any year."
  type OnThisDay {
    "All of them, also those without a description."
    count: Int!
    "The oldest three that have a description."
    sightings: [Sighting!]!
  }

  "Sightings that are close together, as one point on a map."
  type SightingCluster {
    "The average position of the sightings in it."
    latitude: Float!
    longitude: Float!
    count: Int!
    "One of the sightings in it. If count is 1, it is the sighting."
    sightingId: ID!
    "The place with the most sightings in the group, in the country most of them are in."
    city: String
    state: String
    country: String
    """
    True if all of them are at exactly the same position, which is common
    since many reports are placed at the centre of a town. Zooming in can
    never split such a group, so a client can show them as a list instead.
    """
    exact: Boolean!
  }

  "The part of the world a map shows, in degrees."
  input MapBounds {
    south: Float!
    west: Float!
    north: Float!
    east: Float!
  }

  type Query {
    "Returns \\"ok\\" when the server is up."
    health: String!

    """
    The sightings on a date, in any year. Fails with code BAD_USER_INPUT if it
    is not a date. Kept for an hour for each date, until a sighting is added.
    """
    onThisDay(month: Int!, day: Int!): OnThisDay!

    shapes: [String!]!
    "Country codes that have at least one sighting."
    countries: [String!]!

    "Returns null if the id does not exist."
    sighting(id: ID!): Sighting

    """
    The sightings that match, grouped by position for a map. The groups are
    about 64 px wide at the Leaflet \`zoom\` level, so a map gets about the
    same number of points at every zoom. Takes the same \`search\` and
    \`filter\` as \`sightings\`. Sightings without a position are left out.
    """
    sightingClusters(
      search: String
      filter: SightingFilter
      zoom: Int!
      bounds: MapBounds
    ): [SightingCluster!]!

    "Every word in \`search\` must match the city, state, country, shape or comments. \`first\` is limited to 1-100."
    sightings(
      search: String
      filter: SightingFilter
      sort: SightingSort = DATE_DESC
      first: Int = 20
      after: String
    ): SightingConnection!

    """
    A place search with misspelled city and country names corrected, such as
    "Trondheim" for "Trondhiem", or null if nothing is close. Only knows the
    places in the database. For the place search on the report form.
    """
    placeSuggestion(search: String!): String

    "Returns the current user based on the Authorization header, or null if not authenticated."
    me: User
  }

  type Mutation {
    """
    Stores a sighting owned by the current anonymous user. Requires authentication.
    Invalid input fails
    with code BAD_USER_INPUT and a \`fieldErrors\` list of { field, message }
    in the error extensions. More than 30 valid submissions from one IP address
    in an hour fail with code RATE_LIMITED and \`retryAfterSeconds\`.
    """
    createSighting(input: CreateSightingInput!): Sighting!

    "Updates a sighting using the same validation as createSighting. Only its owner may edit it."
    updateSighting(id: ID!, input: CreateSightingInput!): Sighting!

    "Deletes an owned sighting and returns its ID. Missing ownership fails with FORBIDDEN."
    deleteSighting(id: ID!): ID!

    """
    Saves a sighting as a favorite of the current user. Saving one that is
    already saved is not an error. Requires authentication. Fails with code
    NOT_FOUND if there is no such sighting.
    """
    favoriteSighting(id: ID!): Sighting!

    """
    Removes a sighting from the current user's favorites. Removing one that
    is not a favorite is not an error. Requires authentication. Fails with
    code NOT_FOUND if there is no such sighting.
    """
    unfavoriteSighting(id: ID!): Sighting!

    """
    Creates an anonymous user and returns the user and a one-time key.
    The key should be returned to the client once; the server only stores its hash.
    The client sends the key in the Authorization header as "Bearer <key>" on later requests.
    More than 30 users from one IP address in an hour fail with code RATE_LIMITED.
    """
    createAnonymousUser: CreateAnonymousUserPayload!
  }

  "Returned by createAnonymousUser: the user and their one-time key."
  type CreateAnonymousUserPayload {
    user: User!
    "One-time key to be used in Authorization: Bearer <key>. Store it securely on the client."
    key: String!
  }
`

interface Context {
  user?: User | null
  isFavorite?: FavoriteChecker
}

// Made when it is first needed and kept on the context, which lives for one
// request, so all the sightings of a response share one lookup.
function favoriteChecker(context: Context) {
  context.isFavorite ??= createFavoriteChecker(context.user?.id ?? null)
  return context.isFavorite
}

async function changeFavorite(id: string, context: Context, saved: boolean) {
  if (!context.user) {
    throw new GraphQLError('A user key is required to save favorites.', {
      extensions: { code: 'UNAUTHENTICATED' },
    })
  }
  const sighting = await findSightingById(id)
  if (!sighting) {
    throw new GraphQLError('There is no sighting with that id.', {
      extensions: { code: 'NOT_FOUND' },
    })
  }
  if (saved) await addFavorite(context.user.id, id)
  else await removeFavorite(context.user.id, id)
  // favoritedByMe is read after this, so it shows the new state.
  return sighting
}

/**
 * The checked and trimmed input for createSighting and updateSighting.
 * Fails with BAD_USER_INPUT and a `fieldErrors` list otherwise.
 */
async function validSighting(input: CreateSightingInput) {
  const result = validateCreateSighting(input, await findShapes())
  if (!result.ok) {
    throw new GraphQLError('The sighting has invalid fields.', {
      extensions: { code: 'BAD_USER_INPUT', fieldErrors: result.errors },
    })
  }
  return result.value
}

/**
 * Whether a sightings query asks for the filter counts, so they can start
 * at once. A fragment might hold them, so it counts as asking.
 */
function asksForCounts(info: GraphQLResolveInfo) {
  return info.fieldNodes.some((node) =>
    node.selectionSet?.selections.some(
      (selection) =>
        selection.kind !== Kind.FIELD ||
        selection.name.value === 'shapeCounts' ||
        selection.name.value === 'countryCounts',
    ),
  )
}

export const resolvers = {
  Query: {
    health: () => 'ok',
    onThisDay: (_parent: unknown, args: { month: number; day: number }) =>
      findOnThisDay(args.month, args.day),
    shapes: () => findShapes(),
    countries: () => findCountries(),
    sighting: (_parent: unknown, args: { id: string }) =>
      findSightingById(args.id),
    sightings: (
      _parent: unknown,
      args: SightingsArgs,
      _context: unknown,
      info: GraphQLResolveInfo,
    ) => findSightings(args, { startCounts: asksForCounts(info) }),
    sightingClusters: (_parent: unknown, args: ClustersArgs) =>
      findSightingClusters(args),
    placeSuggestion: (_parent: unknown, args: { search: string }) =>
      correctPlaceSpelling(args.search),
    me: (_parent: unknown, _args: unknown, context: { user: User | null }) =>
      context.user ?? null,
  },
  User: {
    sightings: (
      user: User,
      args: { first?: number | null; after?: string | null },
    ) => findSightingsByUserId(user.id, args),
    favorites: (
      user: User,
      args: { first?: number | null; after?: string | null },
    ) => findFavoriteSightings(user.id, args),
  },
  Sighting: {
    ownedByMe: (
      sighting: { createdByUserId: number | null },
      _args: unknown,
      context: { user?: User | null },
    ) => Boolean(context.user && sighting.createdByUserId === context.user.id),
    favoritedByMe: (
      sighting: { id: string },
      _args: unknown,
      context: Context,
    ) => favoriteChecker(context)(String(sighting.id)),
  },
  Mutation: {
    createSighting: async (
      _parent: unknown,
      { input }: { input: CreateSightingInput },
      context: { user?: User | null; clientIp?: string },
    ) => {
      if (!context.user) {
        throw new GraphQLError('A user key is required to submit a sighting.', {
          extensions: { code: 'UNAUTHENTICATED' },
        })
      }
      const sighting = await validSighting(input)
      // Checked after validation, so fixing a rejected form costs nothing.
      enforceRateLimit(rateLimits.createSighting, context.clientIp)
      return insertSighting(sighting, context.user.id)
    },
    updateSighting: async (
      _parent: unknown,
      { id, input }: { id: string; input: CreateSightingInput },
      context: { user?: User | null },
    ) => {
      const current = context.user ? await findSightingById(id) : null
      if (
        !context.user ||
        !current ||
        current.createdByUserId !== context.user.id
      ) {
        throw new GraphQLError('You can only edit your own sightings.', {
          extensions: { code: 'FORBIDDEN' },
        })
      }
      const sighting = await validSighting(input)
      return updateSightingById(id, sighting, context.user.id)
    },
    favoriteSighting: (
      _parent: unknown,
      { id }: { id: string },
      context: Context,
    ) => changeFavorite(id, context, true),
    unfavoriteSighting: (
      _parent: unknown,
      { id }: { id: string },
      context: Context,
    ) => changeFavorite(id, context, false),
    deleteSighting: (
      _parent: unknown,
      { id }: { id: string },
      context: { user?: User | null },
    ) => {
      if (!context.user || !/^[1-9]\d*$/.test(id)) {
        throw new GraphQLError('You can only delete your own sightings.', {
          extensions: { code: 'FORBIDDEN' },
        })
      }
      return deleteSightingById(id, context.user.id)
    },
    // Also limited, since a new account is all it takes to get past a
    // limit per account.
    createAnonymousUser: async (
      _parent: unknown,
      _args: unknown,
      context: { clientIp?: string },
    ) => {
      enforceRateLimit(rateLimits.createAnonymousUser, context.clientIp)
      const { user, key } = await createAnonymousUser()
      return { user, key }
    },
  },
}

/**
 * Hides the message of errors we did not throw ourselves. A failed MySQL
 * query reaches the client as INTERNAL_SERVER_ERROR, and its message, such
 * as "Incorrect DATETIME value", can name tables and columns and means
 * nothing to users. Errors with any other code are ours (BAD_USER_INPUT,
 * FORBIDDEN, RATE_LIMITED and so on) or Apollo's (invalid queries), and
 * are kept. The real error is logged, so it shows in the service log.
 */
export function formatError(
  formattedError: GraphQLFormattedError,
  error: unknown,
): GraphQLFormattedError {
  if (formattedError.extensions?.code !== 'INTERNAL_SERVER_ERROR') {
    return formattedError
  }
  console.error(unwrapResolverError(error))
  // A new object, so no stack trace or other extensions are sent along.
  return {
    message: 'Something went wrong on the server. Please try again later.',
    locations: formattedError.locations,
    path: formattedError.path,
    extensions: { code: 'INTERNAL_SERVER_ERROR' },
  }
}
