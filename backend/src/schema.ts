/**
 * Placeholder schema that only proves the server is running. The real
 * Sighting types and queries will be agreed on by the group and added
 * in a separate issue.
 */
export const typeDefs = `#graphql
  type Query {
    "Returns \\"ok\\" when the server is up."
    health: String!
  }
`

export const resolvers = {
  Query: {
    health: () => 'ok',
  },
}
