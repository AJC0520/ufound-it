import { ApolloServer } from '@apollo/server'
import { startStandaloneServer } from '@apollo/server/standalone'
import { authenticateUser } from './db/users.ts'
import { resolvers, typeDefs } from './schema.ts'

// 3001 is the backend port agreed for the course VM. PORT allows
// overriding it locally if something else is already using 3001.
const port = Number(process.env.PORT) || 3001

const server = new ApolloServer({ typeDefs, resolvers })

const { url } = await startStandaloneServer(server, {
  listen: { port },
  context: async ({ req }) => {
    return { user: await authenticateUser(req.headers.authorization) }
  },
})

console.log(`GraphQL server ready at ${url}`)
