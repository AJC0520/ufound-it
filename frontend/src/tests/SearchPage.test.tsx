import { ApolloClient, ApolloLink } from '@apollo/client'
import { ApolloProvider } from '@apollo/client/react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { delay, of, throwError } from 'rxjs'
import { describe, expect, it, vi } from 'vitest'
import { mockSightings } from './mock-sightings'
import { createCache } from '../graphql/client'
import type { SightingsQueryVariables } from '../graphql/queries'
import SearchPage from '../pages/SearchPage'

vi.mock('../components/SightingMap', () => ({
  default: () => <div data-testid="sighting-map" />,
}))

/**
 * Renders the page with a fake backend that records the variables of every
 * request, so the tests can check what is sent and how often. The search
 * and sorting themselves happen in the database, so they are not tested
 * here.
 *
 * Like the real backend, the cursor is the offset of the next row. Pages
 * hold 5 sightings regardless of `first`, so the 12 mock sightings span
 * three pages. `failRequest` makes that request (1 = the first) fail like
 * an unreachable backend. `latencyMs` delays every answer like a real
 * network, so states that only exist while waiting can be seen.
 */
const FAKE_PAGE_SIZE = 5

function renderSearchPage(
  initialEntry = '/',
  {
    failRequest,
    latencyMs = 0,
  }: { failRequest?: number; latencyMs?: number } = {},
) {
  const requests: SightingsQueryVariables[] = []
  const link = new ApolloLink((operation) => {
    const variables: SightingsQueryVariables = operation.variables
    requests.push(variables)
    if (requests.length === failRequest) {
      return throwError(() => new Error('Network error'))
    }
    const search = (variables.search ?? '').toLowerCase()
    const matches = mockSightings.filter(
      (sighting) => !search || sighting.city?.toLowerCase().includes(search),
    )
    const offset = Number(variables.after ?? 0)
    const page = matches.slice(offset, offset + FAKE_PAGE_SIZE)
    const edges = page.map((node, i) => ({
      __typename: 'SightingEdge',
      cursor: String(offset + i + 1),
      node: { __typename: 'Sighting', ...node },
    }))
    return of({
      data: {
        sightings: {
          __typename: 'SightingConnection',
          edges,
          pageInfo: {
            __typename: 'PageInfo',
            hasNextPage: offset + page.length < matches.length,
            endCursor: edges.at(-1)?.cursor ?? null,
          },
          totalCount: matches.length,
        },
      },
    }).pipe(delay(latencyMs))
  })
  const client = new ApolloClient({ link, cache: createCache() })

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

  it('names the search in the page title', () => {
    renderSearchPage('/?q=oslo')
    expect(document.title).toBe('Sightings matching “oslo” · UFOund it')
  })

  it('uses a plain page title without a search', () => {
    renderSearchPage()
    expect(document.title).toBe('Sightings · UFOund it')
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
    const requests = renderSearchPage('/?q=oslo', { failRequest: 1 })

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

  it('appends the next page on "load more" until the last page', async () => {
    const requests = renderSearchPage()
    expect(
      await screen.findByText('Showing 5 of 12 results'),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('link')).toHaveLength(5)

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(
      await screen.findByText('Showing 10 of 12 results'),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('link')).toHaveLength(10)
    expect(requests[1]).toEqual({ sort: 'DATE_DESC', first: 20, after: '5' })

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('12 results')).toBeInTheDocument()
    expect(screen.getAllByRole('link')).toHaveLength(12)
    expect(
      screen.queryByRole('button', { name: 'Load more' }),
    ).not.toBeInTheDocument()
    expect(requests).toHaveLength(3)
  })

  it('keeps loaded pages per search and starts fresh for a new one', async () => {
    const requests = renderSearchPage()
    await screen.findByText('Showing 5 of 12 results')
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await screen.findByText('Showing 10 of 12 results')

    const searchbox = screen.getByRole('searchbox')
    fireEvent.change(searchbox, { target: { value: 'oslo' } })
    expect(await screen.findByText('1 result')).toBeInTheDocument()
    expect(screen.getAllByRole('link')).toHaveLength(1)

    // Back to the empty search: both loaded pages come from the cache.
    fireEvent.change(searchbox, { target: { value: '' } })
    expect(
      await screen.findByText('Showing 10 of 12 results'),
    ).toBeInTheDocument()
    expect(requests).toHaveLength(3)
  })

  it('keeps loaded results and offers a retry when the next page fails', async () => {
    renderSearchPage('/', { failRequest: 2 })
    await screen.findByText('Showing 5 of 12 results')

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load more sightings',
    )
    expect(screen.getAllByRole('link')).toHaveLength(5)

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(
      await screen.findByText('Showing 10 of 12 results'),
    ).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  describe('result states with a slow backend', () => {
    const LATENCY_MS = 100

    it('shows a loading message until the first results arrive', async () => {
      renderSearchPage('/', { latencyMs: LATENCY_MS })

      expect(screen.getByText('Loading sightings…')).toBeInTheDocument()
      // The header is a live region, so screen readers hear it too.
      expect(screen.getByText('Loading…')).toBeInTheDocument()
      expect(screen.queryByText(/No sightings match/)).not.toBeInTheDocument()

      expect(
        await screen.findByText('Showing 5 of 12 results'),
      ).toBeInTheDocument()
      expect(screen.queryByText('Loading sightings…')).not.toBeInTheDocument()
    })

    it('explains when a search has no matches', async () => {
      renderSearchPage('/?q=atlantis', { latencyMs: LATENCY_MS })

      expect(
        await screen.findByText(/No sightings match your search/),
      ).toBeInTheDocument()
      expect(screen.getByText('0 results')).toBeInTheDocument()
      expect(screen.queryByRole('list')).not.toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: 'Load more' }),
      ).not.toBeInTheDocument()
    })

    it('keeps the previous results visible but busy while a new search loads', async () => {
      renderSearchPage('/', { latencyMs: LATENCY_MS })
      await screen.findByText('Showing 5 of 12 results')

      fireEvent.change(screen.getByRole('searchbox'), {
        target: { value: 'oslo' },
      })

      // After the debounce the new request is in flight: the old list stays
      // instead of flashing to a loading message.
      await waitFor(() =>
        expect(screen.getByRole('list')).toHaveAttribute('aria-busy', 'true'),
      )
      expect(screen.getAllByRole('link')).toHaveLength(5)
      expect(screen.queryByText('Loading sightings…')).not.toBeInTheDocument()

      expect(await screen.findByText('1 result')).toBeInTheDocument()
      expect(screen.getByRole('list')).toHaveAttribute('aria-busy', 'false')
      expect(screen.getAllByRole('link')).toHaveLength(1)
    })
  })
})
