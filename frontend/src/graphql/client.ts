import { ApolloClient, HttpLink, InMemoryCache, ApolloLink } from '@apollo/client'
import type { SightingsQueryData } from './queries'
import { createAuthLink } from './auth-link'

type SightingConnection = SightingsQueryData['sightings']

// BASE_URL is Vite's `base` ("/project2"), so the default is a same-origin
// path that the Vite dev proxy and Apache on the VM both forward to the
// backend. VITE_GRAPHQL_URL is only for pointing at a different backend.
const baseUrl = import.meta.env.BASE_URL.replace(/\/$/, '')
const graphqlUrl = import.meta.env.VITE_GRAPHQL_URL ?? `${baseUrl}/graphql`

/** Exported so tests use the same pagination rules as the app. */
export function createCache() {
  return new InMemoryCache({
    typePolicies: {
      Query: {
        fields: {
          sightings: {
            // One cached list per search, filter and sort. `first` and
            // `after` only pick a page within that list, so they are left
            // out of the key and every page lands in the same entry.
            keyArgs: ['search', 'filter', 'sort'],
            // "Load more" passes `after` and appends its page to what is
            // already loaded. Without `after` it is a fresh first page.
            merge(
              existing: SightingConnection | undefined,
              incoming: SightingConnection,
              { args },
            ) {
              if (!existing || !args?.after) return incoming
              return {
                ...incoming,
                edges: [...existing.edges, ...incoming.edges],
              }
            },
          },
        },
      },
    },
  })
}

export const apolloClient = new ApolloClient({
  link: ApolloLink.from([
    createAuthLink(),
    new HttpLink({ uri: graphqlUrl }),
  ]),
  cache: createCache(),
})
