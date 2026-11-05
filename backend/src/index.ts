import { ApolloServer } from '@apollo/server'
import { startStandaloneServer } from '@apollo/server/standalone'
import { findUserByKeyHash, hashKey } from './db/users.ts'
import { resolvers, typeDefs } from './schema.ts'

// 3001 is the backend port agreed for the course VM. PORT allows
// overriding it locally if something else is already using 3001.
const port = Number(process.env.PORT) || 3001

const server = new ApolloServer({ typeDefs, resolvers })

const { url } = await startStandaloneServer(server, {
  listen: { port },
  context: async ({ req }) => {
    let user = null

    const authHeader = req.headers.authorization
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const key = authHeader.slice('Bearer '.length)
      const keyHash = hashKey(key)
      user = await findUserByKeyHash(keyHash).catch(() => null)
    }

    return { user }
  },
})

console.log(`GraphQL server ready at ${url}`)

