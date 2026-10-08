import { ApolloClient, HttpLink, InMemoryCache } from '@apollo/client'

// BASE_URL is Vite's `base` ("/project2"), so the default is a same-origin
// path that the Vite dev proxy and Apache on the VM both forward to the
// backend. VITE_GRAPHQL_URL is only for pointing at a different backend.
const baseUrl = import.meta.env.BASE_URL.replace(/\/$/, '')
const graphqlUrl = import.meta.env.VITE_GRAPHQL_URL ?? `${baseUrl}/graphql`

export const apolloClient = new ApolloClient({
  link: new HttpLink({ uri: graphqlUrl }),
  cache: new InMemoryCache(),
})
