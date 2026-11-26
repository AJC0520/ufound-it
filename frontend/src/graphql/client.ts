import {
  ApolloClient,
  HttpLink,
  InMemoryCache,
  ApolloLink,
} from '@apollo/client'
import type { SightingsQueryData, UserSightingConnection } from './queries'
import { createAuthLink } from './auth-link'

type SightingConnection = SightingsQueryData['sightings']

// "Load more" passes `after` and appends its page to what is already
// loaded. Without `after` it is a fresh first page.
function appendPage<Page extends { edges: unknown[] }>(
  existing: Page | undefined,
  incoming: Page,
  { args }: { args: Record<string, unknown> | null },
): Page {
  if (!existing || !args?.after) return incoming
  return { ...incoming, edges: [...existing.edges, ...incoming.edges] }
}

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
            // The counts cover every page, and the backend may leave them
            // out of a later page once its cache has expired, so keep the
            // first page's counts.
            merge: (
              existing: SightingConnection | undefined,
              incoming: SightingConnection,
              options,
            ) => {
              const merged = appendPage(existing, incoming, options)
              return merged === incoming || !existing
                ? merged
                : {
                    ...merged,
                    shapeCounts: existing.shapeCounts,
                    countryCounts: existing.countryCounts,
                  }
            },
          },
        },
      },
      User: {
        fields: {
          // A user's sightings and favorites have no search or sort, so every
          // page lands in one list.
          sightings: {
            keyArgs: false,
            merge: (
              existing: UserSightingConnection | undefined,
              incoming: UserSightingConnection,
              options,
            ) => appendPage(existing, incoming, options),
          },
          favorites: {
            keyArgs: false,
            merge: (
              existing: UserSightingConnection | undefined,
              incoming: UserSightingConnection,
              options,
            ) => appendPage(existing, incoming, options),
          },
        },
      },
    },
  })
}

export const apolloClient = new ApolloClient({
  link: ApolloLink.from([createAuthLink(), new HttpLink({ uri: graphqlUrl })]),
  cache: createCache(),
})
