import { GraphQLError } from 'graphql'
import {
  findCountries,
  findOnThisDay,
  findShapes,
  findSightingById,
  findSightingClusters,
  findSightings,
  insertSighting,
  type ClustersArgs,
  type SightingsArgs,
} from './db/sightings.ts'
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
  }

  enum SightingSort {
    DATE_DESC
    DATE_ASC
    CITY_ASC
    SHAPE_ASC
  }

  "All fields are optional and combined with AND."
  input SightingFilter {
    shape: String
    country: String
    state: String
    "ISO 8601 date, inclusive."
    dateFrom: String
    "ISO 8601 date, inclusive."
    dateTo: String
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
    "Number of matches across all pages, counted up to 10000."
    totalCount: Int!
    "True if there are more than 10000 matches, so totalCount is a lower bound."
    totalCountCapped: Boolean!
  }

  "A new sighting from a user. Validated on the server, see createSighting."
  input CreateSightingInput {
    "Local time where it was seen, no timezone, e.g. 2005-01-01T00:30. Not in the future."
    datetime: String!
    city: String!
    state: String
    country: String!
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

    "\`search\` matches city, shape and comments. \`first\` is limited to 1-100."
    sightings(
      search: String
      filter: SightingFilter
      sort: SightingSort = DATE_DESC
      first: Int = 20
      after: String
    ): SightingConnection!
  }

  type Mutation {
    """
    Stores a user-submitted sighting and returns it. Invalid input fails
    with code BAD_USER_INPUT and a \`fieldErrors\` list of { field, message }
    in the error extensions.
    """
    createSighting(input: CreateSightingInput!): Sighting!
  }
`

export const resolvers = {
  Query: {
    health: () => 'ok',
    onThisDay: (_parent: unknown, args: { month: number; day: number }) =>
      findOnThisDay(args.month, args.day),
    shapes: () => findShapes(),
    countries: () => findCountries(),
    sighting: (_parent: unknown, args: { id: string }) =>
      findSightingById(args.id),
    sightings: (_parent: unknown, args: SightingsArgs) => findSightings(args),
    sightingClusters: (_parent: unknown, args: ClustersArgs) =>
      findSightingClusters(args),
  },
  Mutation: {
    createSighting: (
      _parent: unknown,
      { input }: { input: CreateSightingInput },
    ) => {
      const result = validateCreateSighting(input)
      if (!result.ok) {
        throw new GraphQLError('The sighting has invalid fields.', {
          extensions: { code: 'BAD_USER_INPUT', fieldErrors: result.errors },
        })
      }
      return insertSighting(result.value)
    },
  },
}
