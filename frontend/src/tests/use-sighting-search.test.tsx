import { ApolloClient, ApolloLink } from '@apollo/client'
import { ApolloProvider } from '@apollo/client/react'
import { act, renderHook, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { MemoryRouter, useLocation } from 'react-router'
import { of } from 'rxjs'
import { describe, expect, it } from 'vitest'
import { createCache } from '../graphql/client'
import type { SightingsQueryVariables } from '../graphql/queries'
import { useSightingSearch } from '../hooks/use-sighting-search'

function setup(initialEntry: string) {
  const requests: SightingsQueryVariables[] = []
  const client = new ApolloClient({
    cache: createCache(),
    link: new ApolloLink((operation) => {
      requests.push(operation.variables)
      return of({
        data: {
          sightings: {
            edges: [],
            totalCount: 0,
            totalCountCapped: false,
            suggestion: null,
            shapeCounts: [],
            countryCounts: [],
            pageInfo: { hasNextPage: false, endCursor: null },
          },
        },
      })
    }),
  })
  function Wrapper({ children }: { children: ReactNode }) {
    return (
      <ApolloProvider client={client}>
        <MemoryRouter initialEntries={[initialEntry]}>{children}</MemoryRouter>
      </ApolloProvider>
    )
  }
  const hook = renderHook(
    () => ({ search: useSightingSearch(), location: useLocation() }),
    { wrapper: Wrapper },
  )
  return { ...hook, requests }
}

describe('useSightingSearch filters', () => {
  it('maps URL date keys to API fields alongside search and sort', async () => {
    const { result, requests } = setup(
      '/?q=light&sort=city-asc&shape=disk&country=no&from=1990-01-01&to=2000-12-31',
    )
    await waitFor(() => expect(result.current.search.loading).toBe(false))
    expect(requests[0]).toEqual({
      search: 'light',
      sort: 'CITY_ASC',
      first: 10,
      filter: {
        shape: ['disk'],
        country: ['no'],
        dateFrom: '1990-01-01',
        dateTo: '2000-12-31',
      },
    })
  })

  it('removes an individual filter without removing unrelated URL state', async () => {
    const { result, requests } = setup(
      '/?q=light&country=no&country=us&shape=disk&shape=light',
    )
    await waitFor(() => expect(result.current.search.loading).toBe(false))
    expect(requests[0]?.filter).toEqual({
      shape: ['disk', 'light'],
      country: ['no', 'us'],
    })
    act(() => result.current.search.setFilter('shape', ['light']))
    await waitFor(() =>
      expect(requests.at(-1)?.filter).toEqual({
        shape: ['light'],
        country: ['no', 'us'],
      }),
    )
    expect(result.current.location.search).toBe(
      '?q=light&country=no&country=us&shape=light',
    )
  })

  it('clears all filters atomically while keeping search, sort and other parameters', async () => {
    const { result, requests } = setup(
      '/?q=light&sort=city-asc&shape=disk&shape=light&country=no&country=us&from=1990-01-01&to=2000-12-31&area=1%2C2%2C3%2C4&other=keep',
    )
    await waitFor(() => expect(result.current.search.loading).toBe(false))
    expect(requests[0]?.filter).toEqual({
      shape: ['disk', 'light'],
      country: ['no', 'us'],
      dateFrom: '1990-01-01',
      dateTo: '2000-12-31',
      bounds: { south: 1, west: 2, north: 3, east: 4 },
    })
    act(() => result.current.search.clearFilters())
    await waitFor(() => expect(requests.at(-1)).not.toHaveProperty('filter'))
    expect(requests).toHaveLength(2)
    expect(result.current.location.search).toBe(
      '?q=light&sort=city-asc&other=keep',
    )
    expect(result.current.search.filters).toEqual({
      shape: [],
      country: [],
      from: '',
      to: '',
      area: '',
    })
  })
})
