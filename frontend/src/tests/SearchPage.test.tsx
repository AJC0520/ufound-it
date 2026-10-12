import { ApolloClient, ApolloLink, InMemoryCache } from '@apollo/client'
import { ApolloProvider } from '@apollo/client/react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { of, throwError } from 'rxjs'
import { describe, expect, it, vi } from 'vitest'
import { mockSightings } from '../data/mock-sightings'
import type { SightingsQueryVariables } from '../graphql/queries'
import SearchPage from '../pages/SearchPage'

vi.mock('../components/SightingMap', () => ({
  default: () => <div data-testid="sighting-map" />,
}))

/**
 * Renders the page with a fake backend that records the variables of every
 * request, so the tests can check what is sent and how often. The search
 * and sorting themselves happen in the database, so they are not tested
 * here. With `failFirst`, the first request fails like an unreachable
 * backend would.
 */
function renderSearchPage(initialEntry = '/', { failFirst = false } = {}) {
  const requests: SightingsQueryVariables[] = []
  const link = new ApolloLink((operation) => {
    requests.push(operation.variables)
    if (failFirst && requests.length === 1) {
      return throwError(() => new Error('Network error'))
    }
    const search = (operation.variables.search ?? '').toLowerCase()
    const matches = mockSightings.filter(
      (sighting) => !search || sighting.city?.toLowerCase().includes(search),
    )
    return of({
      data: {
        sightings: {
          __typename: 'SightingConnection',
          edges: matches.map((node) => ({
            __typename: 'SightingEdge',
            cursor: node.id,
            node: { __typename: 'Sighting', ...node },
          })),
          pageInfo: {
            __typename: 'PageInfo',
            hasNextPage: false,
            endCursor: null,
          },
          totalCount: matches.length,
        },
      },
    })
  })
  const client = new ApolloClient({ link, cache: new InMemoryCache() })

  render(
    <ApolloProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <SearchPage />
      </MemoryRouter>
    </ApolloProvider>,
  )
  return requests
}

const DEBOUNCE_MS = 300

describe('SearchPage', () => {
  it('requests the search from the URL with the API sort name', async () => {
    const requests = renderSearchPage('/?q=oslo')

    expect(screen.getByRole('searchbox')).toHaveValue('oslo')
    expect(
      await screen.findByRole('link', { name: 'Oslo, NO' }),
    ).toBeInTheDocument()
    expect(requests).toEqual([{ search: 'oslo', sort: 'DATE_DESC', first: 20 }])
  })

  it('sends one request after typing stops, not one per keystroke', async () => {
    const requests = renderSearchPage()
    await waitFor(() => expect(requests).toHaveLength(1))

    const searchbox = screen.getByRole('searchbox')
    for (const value of ['p', 'ph', 'pho', 'phoenix']) {
      fireEvent.change(searchbox, { target: { value } })
    }

    await waitFor(() => expect(requests).toHaveLength(2))
    // Wait out another debounce period to prove no later request follows.
    await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS + 100))

    expect(requests).toHaveLength(2)
    expect(screen.getAllByRole('link')).toHaveLength(1)
    expect(requests[1]).toEqual({
      search: 'phoenix',
      sort: 'DATE_DESC',
      first: 20,
    })
  })

  it('does not send a new request for trailing whitespace', async () => {
    const requests = renderSearchPage('/?q=oslo')
    await waitFor(() => expect(requests).toHaveLength(1))

    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'oslo ' },
    })
    await new Promise((resolve) => setTimeout(resolve, DEBOUNCE_MS + 100))

    expect(requests).toHaveLength(1)
  })

  it('sends the API sort name when the sort changes', async () => {
    const requests = renderSearchPage()
    await waitFor(() => expect(requests).toHaveLength(1))

    fireEvent.change(screen.getByRole('combobox', { name: 'Sort by' }), {
      target: { value: 'city-asc' },
    })

    await waitFor(() => expect(requests).toHaveLength(2))
    expect(requests[1]).toEqual({ sort: 'CITY_ASC', first: 20 })
  })

  it('shows an error when the backend fails and loads again on retry', async () => {
    const requests = renderSearchPage('/?q=oslo', { failFirst: true })

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load sightings',
    )

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(
      await screen.findByRole('link', { name: 'Oslo, NO' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(requests).toHaveLength(2)
  })
})
