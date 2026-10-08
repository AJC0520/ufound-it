import {
  findSightingById,
  findSightings,
  type SightingsArgs,
} from './db/sightings.ts'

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
    "Number of matches across all pages."
    totalCount: Int!
  }

  type Query {
    "Returns \\"ok\\" when the server is up."
    health: String!

    "Returns null if the id does not exist."
    sighting(id: ID!): Sighting

    "\`search\` matches city, shape and comments. \`first\` is limited to 1-100."
    sightings(
      search: String
      filter: SightingFilter
      sort: SightingSort = DATE_DESC
      first: Int = 20
      after: String
    ): SightingConnection!
  }
`

export const resolvers = {
  Query: {
    health: () => 'ok',
    sighting: (_parent: unknown, args: { id: string }) =>
      findSightingById(args.id),
    sightings: (_parent: unknown, args: SightingsArgs) => findSightings(args),
  },
}
