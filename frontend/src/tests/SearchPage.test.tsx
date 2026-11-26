import { ApolloClient, ApolloLink } from '@apollo/client'
import { ApolloProvider } from '@apollo/client/react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { delay, of, throwError } from 'rxjs'
import { describe, expect, it, vi } from 'vitest'
import { mockSightings } from './mock-sightings'
import { createCache } from '../graphql/client'
import type { SightingsQueryVariables } from '../graphql/queries'
import SearchPage from '../pages/SearchPage'

// "On this day" has its own tests (HomeDiscover.test.tsx), and its query
// would need a mock in every test here.
vi.mock('../components/HomeDiscover', () => ({ default: () => null }))

vi.mock('../components/SightingMap', () => ({
  default: () => <div data-testid="sighting-map" />,
}))

// The map is tested through what the page hands it, not through Leaflet.
vi.mock('../components/SightingClusterMap', () => ({
  default: ({
    search,
    onShowArea,
  }: {
    search: object
    onShowArea: (area: {
      south: number
      west: number
      north: number
      east: number
    }) => void
  }) => (
    <div data-testid="cluster-map">
      {JSON.stringify(search)}
      <button
        type="button"
        onClick={() =>
          onShowArea({ south: 59.91, west: 10.75, north: 59.92, east: 10.76 })
        }
      >
        Show area
      </button>
    </div>
  ),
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

// The links of the results, not the credit for the map pictures under them.
function resultLinks() {
  return screen.getAllByRole('link', {
    name: (name) => name !== 'OpenStreetMap contributors',
  })
}

function CurrentUrl() {
  return <output aria-label="Current URL">{useLocation().search}</output>
}

function renderSearchPage(
  initialEntry = '/',
  {
    failRequest,
    failOptions = false,
    latencyMs = 0,
    sightings = mockSightings,
  }: {
    failRequest?: number
    failOptions?: boolean
    latencyMs?: number
    sightings?: typeof mockSightings
  } = {},
) {
  const requests: SightingsQueryVariables[] = []
  // The filter counts are a query of their own.
  const countRequests: SightingsQueryVariables[] = []
  let optionRequests = 0
  const link = new ApolloLink((operation) => {
    if (operation.operationName === 'FilterOptions') {
      optionRequests += 1
      if (failOptions && optionRequests === 1) {
        return throwError(() => new Error('Options unavailable'))
      }
      return of({
        data: {
          shapes: [
            ...new Set(
              sightings.map((sighting) => sighting.shape).filter(Boolean),
            ),
          ].sort(),
          countries: [
            ...new Set(
              sightings.map((sighting) => sighting.country).filter(Boolean),
            ),
          ].sort(),
        },
      }).pipe(delay(latencyMs))
    }
    const variables: SightingsQueryVariables = operation.variables
    const shapeValues = [
      ...new Set(
        sightings
          .map(({ shape }) => shape)
          .filter((shape): shape is string => shape !== null),
      ),
    ]
    const shapeCounts = shapeValues.map((value) => ({
      value,
      count: sightings.filter((sighting) => sighting.shape === value).length,
    }))
    const countryCounts = [
      ...new Set(sightings.map(({ country }) => country).filter(Boolean)),
    ].map((value) => ({
      value,
      count: sightings.filter((sighting) => sighting.country === value).length,
    }))
    if (operation.operationName === 'FilterCounts') {
      countRequests.push(variables)
      return of({
        data: {
          sightings: {
            __typename: 'SightingConnection',
            shapeCounts,
            countryCounts,
          },
        },
      }).pipe(delay(latencyMs))
    }
    requests.push(variables)
    if (requests.length === failRequest) {
      return throwError(() => new Error('Network error'))
    }
    const search = (variables.search ?? '').toLowerCase()
    const filter = variables.filter
    const matches = sightings.filter((sighting) => {
      const date = sighting.datetime?.slice(0, 10)
      return (
        (!search || sighting.city?.toLowerCase().includes(search)) &&
        (!filter?.shape?.length ||
          (sighting.shape !== null && filter.shape.includes(sighting.shape))) &&
        (!filter?.country?.length ||
          filter.country.includes(sighting.country ?? '')) &&
        (!filter?.dateFrom || (date && date >= filter.dateFrom)) &&
        (!filter?.dateTo || (date && date <= filter.dateTo))
      )
    })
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
          totalCountCapped: false,
          // Like the backend, a corrected spelling when nothing matches.
          suggestion:
            matches.length === 0 && search === 'osllo' ? 'oslo' : null,
        },
      },
    }).pipe(delay(latencyMs))
  })
  const client = new ApolloClient({ link, cache: createCache() })

  render(
    <ApolloProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <SearchPage />
        <CurrentUrl />
      </MemoryRouter>
    </ApolloProvider>,
  )
  // The list's requests, with the count requests on the side. Not
  // enumerable, so tests that compare the list's requests are unaffected.
  return Object.defineProperty(requests, 'countRequests', {
    value: countRequests,
  }) as typeof requests & { countRequests: SightingsQueryVariables[] }
}

const DEBOUNCE_MS = 300

describe('SearchPage', () => {
  it('closes the other option group when a filter is opened', async () => {
    const user = userEvent.setup()
    renderSearchPage()
    const shape = screen.getByRole('button', { name: 'Shape All' })
    const country = screen.getByRole('button', { name: 'Country All' })

    await user.click(shape)
    expect(shape).toHaveAttribute('aria-expanded', 'true')
    expect(document.getElementById('filter-shape-options')).not.toHaveAttribute(
      'hidden',
    )

    await user.click(country)
    expect(shape).toHaveAttribute('aria-expanded', 'false')
    expect(country).toHaveAttribute('aria-expanded', 'true')
    expect(document.getElementById('filter-shape-options')).toHaveAttribute(
      'hidden',
    )
    expect(
      document.getElementById('filter-country-options'),
    ).not.toHaveAttribute('hidden')
  })

  it('closes filter options when the sort control receives focus', async () => {
    const user = userEvent.setup()
    renderSearchPage()
    const shape = screen.getByRole('button', { name: 'Shape All' })

    await user.click(shape)
    expect(shape).toHaveAttribute('aria-expanded', 'true')
    await user.click(screen.getByLabelText('Sort by'))
    expect(shape).toHaveAttribute('aria-expanded', 'false')
    expect(document.getElementById('filter-shape-options')).toHaveAttribute(
      'hidden',
    )
  })

  it('closes an open option group when either date filter receives focus', async () => {
    const user = userEvent.setup()
    renderSearchPage()
    const shape = screen.getByRole('button', { name: 'Shape All' })

    for (const dateFilter of ['From', 'To']) {
      await user.click(shape)
      expect(shape).toHaveAttribute('aria-expanded', 'true')
      await user.click(screen.getByLabelText(dateFilter))
      expect(shape).toHaveAttribute('aria-expanded', 'false')
      expect(document.getElementById('filter-shape-options')).toHaveAttribute(
        'hidden',
      )
    }
  })

  it('selects multiple shapes and countries, shows counts, and removes one selection', async () => {
    const user = userEvent.setup()
    const requests = renderSearchPage()

    await user.click(screen.getByRole('button', { name: 'Shape All' }))
    expect(
      await screen.findByRole('checkbox', { name: 'light (2)' }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'light (2)' }))
    await user.click(screen.getByRole('checkbox', { name: 'triangle (1)' }))

    await user.click(screen.getByRole('button', { name: 'Country All' }))
    expect(
      await screen.findByRole('checkbox', { name: 'Norway (4)' }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole('checkbox', { name: 'Norway (4)' }))
    await user.click(
      screen.getByRole('checkbox', { name: 'United States (6)' }),
    )
    await user.click(screen.getByRole('button', { name: 'Shape 2 selected' }))

    await waitFor(() =>
      expect(requests.at(-1)?.filter).toEqual({
        shape: ['light', 'triangle'],
        country: ['no', 'us'],
      }),
    )
    const params = new URLSearchParams(
      screen.getByLabelText('Current URL').textContent ?? '',
    )
    expect(params.getAll('shape')).toEqual(['light', 'triangle'])
    expect(params.getAll('country')).toEqual(['no', 'us'])

    await user.click(
      screen.getByRole('button', { name: 'Remove Shape: light' }),
    )
    await waitFor(() =>
      expect(requests.at(-1)?.filter).toEqual({
        shape: ['triangle'],
        country: ['no', 'us'],
      }),
    )
    await user.click(screen.getByRole('button', { name: 'Shape 1 selected' }))
    expect(screen.getByRole('checkbox', { name: 'triangle (1)' })).toBeChecked()
    expect(
      screen.getByRole('button', { name: 'Remove Shape: triangle' }),
    ).toBeInTheDocument()
  })

  it('describes the shape filter to screen readers', async () => {
    renderSearchPage('/')

    expect(
      await screen.findByRole('button', { name: 'Shape All' }),
    ).toHaveAccessibleDescription(/The shape the witness reported/)
  })

  it('lists New Zealand from the API and finds an enriched Gisborne sighting', async () => {
    const user = userEvent.setup()
    const requests = renderSearchPage('/', {
      sightings: [
        mockSightings[0],
        {
          ...mockSightings[0],
          id: 'gisborne',
          city: 'Gisborne',
          state: null,
          country: 'nz',
          latitude: -38.662334,
          longitude: 178.017649,
        },
      ],
    })
    await user.click(screen.getByRole('button', { name: 'Country All' }))
    await user.click(
      await screen.findByRole('checkbox', { name: 'New Zealand (1)' }),
    )
    expect(await screen.findByText('1 result')).toBeInTheDocument()
    expect(await screen.findByText('Gisborne, New Zealand')).toBeInTheDocument()
    expect(
      screen.queryByText('San Marcos, TX, United States'),
    ).not.toBeInTheDocument()
    expect(requests.at(-1)?.filter).toEqual({ country: ['nz'] })
    expect(screen.getByLabelText('Current URL')).toHaveTextContent('country=nz')
  })

  it('restores all labeled filters from the URL and displays country names', async () => {
    const user = userEvent.setup()
    const requests = renderSearchPage(
      '/?q=london&sort=city-asc&shape=disk&country=gb&from=2010-01-22&to=2010-01-22',
    )
    await user.click(screen.getByRole('button', { name: 'Shape 1 selected' }))
    await user.click(screen.getByRole('button', { name: 'Country 1 selected' }))
    expect(
      await screen.findByRole('checkbox', { name: 'United Kingdom (1)' }),
    ).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Shape 1 selected' }))
    expect(screen.getByRole('checkbox', { name: 'disk (1)' })).toBeChecked()
    expect(screen.getByLabelText('From')).toHaveValue('2010-01-22')
    expect(screen.getByLabelText('To')).toHaveValue('2010-01-22')
    expect(
      screen.getByRole('list', { name: 'Active filters' }),
    ).toHaveTextContent('Country: United Kingdom')
    expect(await screen.findByText('1 result')).toBeInTheDocument()
    expect(requests[0]).toEqual({
      search: 'london',
      sort: 'CITY_ASC',
      first: 10,
      filter: {
        shape: ['disk'],
        country: ['gb'],
        dateFrom: '2010-01-22',
        dateTo: '2010-01-22',
      },
    })
  })

  it('updates the URL and query from every filter control', async () => {
    const user = userEvent.setup()
    const requests = renderSearchPage()
    await user.click(screen.getByRole('button', { name: 'Shape All' }))
    await user.click(screen.getByRole('checkbox', { name: 'light (2)' }))
    await user.click(screen.getByRole('button', { name: 'Country All' }))
    await user.click(screen.getByRole('checkbox', { name: 'Norway (4)' }))
    fireEvent.change(screen.getByLabelText('From'), {
      target: { value: '2008-01-01' },
    })
    fireEvent.change(screen.getByLabelText('To'), {
      target: { value: '2008-12-31' },
    })
    expect(await screen.findByText('1 result')).toBeInTheDocument()
    await waitFor(() =>
      expect(requests.at(-1)?.filter).toEqual({
        shape: ['light'],
        country: ['no'],
        dateFrom: '2008-01-01',
        dateTo: '2008-12-31',
      }),
    )
    const params = new URLSearchParams(
      screen.getByLabelText('Current URL').textContent ?? '',
    )
    expect([...params.entries()]).toEqual([
      ['shape', 'light'],
      ['country', 'no'],
      ['from', '2008-01-01'],
      ['to', '2008-12-31'],
    ])
    expect(screen.getByLabelText('From')).toHaveAttribute('max', '2008-12-31')
    expect(screen.getByLabelText('To')).toHaveAttribute('min', '2008-01-01')
  })

  it('clears only filters using the keyboard and preserves search and sort', async () => {
    const user = userEvent.setup()
    const requests = renderSearchPage(
      '/?q=oslo&sort=city-asc&country=no&shape=light&from=2008-01-01&to=2008-12-31',
    )
    await screen.findByText('1 result')
    screen.getByRole('button', { name: 'Shape 1 selected' }).focus()
    await user.tab()
    expect(
      screen.getByRole('button', { name: 'Country 1 selected' }),
    ).toHaveFocus()
    await user.tab()
    expect(screen.getByLabelText('From')).toHaveFocus()
    const clear = screen.getByRole('button', { name: 'Clear filters' })
    clear.focus()
    await user.keyboard('{Enter}')
    await waitFor(() =>
      expect(requests.at(-1)).toEqual({
        search: 'oslo',
        sort: 'CITY_ASC',
        first: 10,
      }),
    )
    expect(screen.getByLabelText('Current URL')).toHaveTextContent(
      '?q=oslo&sort=city-asc',
    )
    expect(
      screen.queryByRole('list', { name: 'Active filters' }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Shape All' }),
    ).toBeInTheDocument()
  })

  it('removes one filter from its chip and moves focus to its field', async () => {
    const user = userEvent.setup()
    const requests = renderSearchPage('/?country=no&shape=light')
    await screen.findByText('1 result')
    await user.click(
      screen.getByRole('button', { name: 'Remove Shape: light' }),
    )
    await waitFor(() =>
      expect(requests.at(-1)?.filter).toEqual({ country: ['no'] }),
    )
    expect(screen.getByRole('button', { name: 'Shape All' })).toHaveFocus()
    expect(
      screen.getByRole('button', { name: 'Remove Country: Norway' }),
    ).toBeInTheDocument()
  })

  it('shows the date filters in the chips as the result list shows dates', async () => {
    renderSearchPage('/?from=2001-05-03&to=2008-12-31')
    expect(
      await screen.findByRole('button', { name: 'Remove From: May 3, 2001' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Remove To: Dec 31, 2008' }),
    ).toBeInTheDocument()
  })

  it('clears all filters without moving focus to shape', async () => {
    const user = userEvent.setup()
    renderSearchPage('/?country=no&shape=light&from=2008-01-01')
    await screen.findByText('1 result')
    const clear = screen.getByRole('button', { name: 'Clear filters' })
    const shapeButton = screen.getByRole('button', { name: 'Shape 1 selected' })
    clear.focus()
    await user.click(clear)
    await waitFor(() =>
      expect(
        screen.queryByRole('list', { name: 'Active filters' }),
      ).not.toBeInTheDocument(),
    )
    expect(shapeButton).not.toHaveFocus()
  })

  it('shows and hides the filter fields from the Filters toggle', async () => {
    const user = userEvent.setup()
    renderSearchPage()
    const toggle = screen.getByRole('button', { name: 'Filters' })
    const fields = screen.getByRole('group', { name: 'Filters' })

    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(toggle).toHaveAttribute('aria-controls', fields.id)
    expect(fields).toHaveClass('search-filters--collapsed')

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(fields).not.toHaveClass('search-filters--collapsed')
  })

  it('moves focus to the Filters toggle when the fields are hidden', async () => {
    // Stands in for a small screen, where CSS hides the collapsed fields.
    // jsdom applies no CSS and has no checkVisibility of its own.
    HTMLElement.prototype.checkVisibility = () => false
    try {
      const user = userEvent.setup()
      renderSearchPage('/?country=no')
      await user.click(
        await screen.findByRole('button', { name: 'Remove Country: Norway' }),
      )
      expect(screen.getByRole('button', { name: 'Filters' })).toHaveFocus()
    } finally {
      // @ts-expect-error Removes the stub so jsdom is as before.
      delete HTMLElement.prototype.checkVisibility
    }
  })

  it('keeps filters on load more and separates filtered pages in the cache', async () => {
    const user = userEvent.setup()
    const requests = renderSearchPage('/?country=us&sort=date-asc')
    await screen.findByText('Showing 5 of 6 results')
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    await screen.findByText('6 results')
    expect(requests.at(-1)).toEqual({
      sort: 'DATE_ASC',
      first: 10,
      filter: { country: ['us'] },
      after: '5',
    })
    await user.click(screen.getByRole('button', { name: 'Country 1 selected' }))
    await user.click(
      screen.getByRole('checkbox', { name: 'United States (6)' }),
    )
    await screen.findByText('Showing 5 of 12 results')
    expect(requests.at(-1)).not.toHaveProperty('after')
    await user.click(
      screen.getByRole('checkbox', { name: 'United States (6)' }),
    )
    await screen.findByText('6 results')
    expect(requests).toHaveLength(3)
  })

  // Counting reads every match, so the counts are a query of their own that
  // only runs while a filter list is open.
  describe('filter counts', () => {
    it('shows the results without asking for the counts', async () => {
      const requests = renderSearchPage('/?q=oslo')
      await screen.findByRole('link', { name: 'Oslo, Norway' })

      expect(requests.countRequests).toEqual([])
    })

    it('asks for them with the same search and filters when a list opens, not on load more', async () => {
      const user = userEvent.setup()
      const requests = renderSearchPage('/?country=us&sort=date-asc')
      await screen.findByText('Showing 5 of 6 results')

      await user.click(
        screen.getByRole('button', { name: 'Country 1 selected' }),
      )
      expect(
        await screen.findByRole('checkbox', { name: 'United States (6)' }),
      ).toBeInTheDocument()
      expect(requests.countRequests).toEqual([{ filter: { country: ['us'] } }])

      fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
      await screen.findByText('6 results')
      expect(requests.countRequests).toHaveLength(1)
    })

    it('updates them when a filter changes, and reuses them for the same search', async () => {
      const user = userEvent.setup()
      const requests = renderSearchPage('/?country=us')
      await screen.findByText('Showing 5 of 6 results')
      const country = () => screen.getByRole('button', { name: /^Country/ })

      await user.click(country())
      await user.click(
        await screen.findByRole('checkbox', { name: 'United States (6)' }),
      )
      await waitFor(() => expect(requests.countRequests).toHaveLength(2))
      expect(requests.countRequests[1]).toEqual({})

      // Closed and opened again for the same search: Apollo has them.
      await user.click(country())
      await user.click(country())
      await screen.findByRole('checkbox', { name: 'United States (6)' })
      expect(requests.countRequests).toHaveLength(2)
    })
  })

  it('mentions filters when they exclude every sighting', async () => {
    renderSearchPage('/?shape=disk&country=no')
    expect(
      await screen.findByText(/No sightings match your search and filters/),
    ).toBeInTheDocument()
  })

  it('offers a corrected search when nothing matches, and runs it', async () => {
    const user = userEvent.setup()
    renderSearchPage('/?q=osllo')

    expect(
      await screen.findByText(/No sightings match “osllo”/),
    ).toHaveTextContent('Did you mean oslo?')
    await user.click(screen.getByRole('button', { name: 'oslo' }))

    // Focus goes back to the search box, since the button is about to go.
    expect(screen.getByRole('searchbox')).toHaveValue('oslo')
    expect(screen.getByRole('searchbox')).toHaveFocus()
    expect(
      await screen.findByRole('link', { name: 'Oslo, Norway' }),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Did you mean/)).not.toBeInTheDocument()
  })

  it('can retry failed filter options without losing the results or URL filters', async () => {
    const user = userEvent.setup()
    renderSearchPage('/?country=no', { failOptions: true })
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load filter options',
    )
    expect(await screen.findByText('4 results')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Remove Country: Norway' }),
    ).toBeInTheDocument()
    await user.click(
      screen.getByRole('button', { name: 'Retry filter options' }),
    )
    await user.click(screen.getByRole('button', { name: 'Country 1 selected' }))
    expect(
      await screen.findByRole('checkbox', { name: 'United States (6)' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Current URL')).toHaveTextContent(
      '?country=no',
    )
  })

  it('requests the search from the URL with the API sort name', async () => {
    const requests = renderSearchPage('/?q=oslo')

    expect(screen.getByRole('searchbox')).toHaveValue('oslo')
    expect(
      await screen.findByRole('link', { name: 'Oslo, Norway' }),
    ).toBeInTheDocument()
    expect(requests).toEqual([{ search: 'oslo', sort: 'DATE_DESC', first: 10 }])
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
    expect(resultLinks()).toHaveLength(1)
    expect(requests[1]).toEqual({
      search: 'phoenix',
      sort: 'DATE_DESC',
      first: 10,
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
    expect(requests[1]).toEqual({ sort: 'CITY_ASC', first: 10 })
  })

  it('sorts by submission date with "Recently submitted" and keeps it in the URL', async () => {
    const requests = renderSearchPage()
    await waitFor(() => expect(requests).toHaveLength(1))

    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Sort by' }),
      'Recently submitted',
    )

    await waitFor(() => expect(requests).toHaveLength(2))
    expect(requests[1]).toEqual({ sort: 'POSTED_DESC', first: 10 })
    expect(screen.getByLabelText('Current URL')).toHaveTextContent(
      '?sort=posted-desc',
    )
  })

  it('shows an error when the backend fails and loads again on retry', async () => {
    const requests = renderSearchPage('/?q=oslo', { failRequest: 1 })

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load sightings',
    )

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    expect(
      await screen.findByRole('link', { name: 'Oslo, Norway' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(requests).toHaveLength(2)
  })

  it('appends the next page on "load more" until the last page', async () => {
    const requests = renderSearchPage()
    expect(
      await screen.findByText('Showing 5 of 12 results'),
    ).toBeInTheDocument()
    expect(resultLinks()).toHaveLength(5)

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(
      await screen.findByText('Showing 10 of 12 results'),
    ).toBeInTheDocument()
    expect(resultLinks()).toHaveLength(10)
    expect(requests[1]).toEqual({ sort: 'DATE_DESC', first: 10, after: '5' })

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(await screen.findByText('12 results')).toBeInTheDocument()
    expect(resultLinks()).toHaveLength(12)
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
    expect(resultLinks()).toHaveLength(1)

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
    expect(resultLinks()).toHaveLength(5)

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
      expect(resultLinks()).toHaveLength(5)
      expect(screen.queryByText('Loading sightings…')).not.toBeInTheDocument()

      expect(await screen.findByText('1 result')).toBeInTheDocument()
      expect(screen.getByRole('list')).toHaveAttribute('aria-busy', 'false')
      expect(resultLinks()).toHaveLength(1)
    })
  })

  describe('map area', () => {
    it('filters the list to the area in the URL, with a chip that removes it', async () => {
      const user = userEvent.setup()
      const requests = renderSearchPage('/?area=59.91,10.75,59.92,10.76')

      await waitFor(() => expect(requests).toHaveLength(1))
      expect(requests[0].filter).toEqual({
        bounds: { south: 59.91, west: 10.75, north: 59.92, east: 10.76 },
      })

      await user.click(
        await screen.findByRole('button', { name: 'Remove Map area' }),
      )

      expect(screen.getByLabelText('Current URL')).toHaveTextContent(/^$/)
      expect(
        screen.queryByRole('button', { name: 'Remove Map area' }),
      ).not.toBeInTheDocument()
      // Focus moves to the search, since the area has no field of its own.
      expect(screen.getByLabelText('Search sightings')).toHaveFocus()
    })

    it('ignores an area that is not four numbers in order', async () => {
      const requests = renderSearchPage('/?area=oslo')

      await waitFor(() => expect(requests).toHaveLength(1))
      expect(requests[0].filter).toBeUndefined()
      expect(
        screen.queryByRole('button', { name: 'Remove Map area' }),
      ).not.toBeInTheDocument()
    })

    it('opens the list for the area when a group on the map asks for it', async () => {
      const user = userEvent.setup()
      renderSearchPage('/?view=map')

      await user.click(await screen.findByRole('button', { name: 'Show area' }))

      expect(await screen.findByLabelText('Sort by')).toBeInTheDocument()
      expect(screen.getByLabelText('Current URL')).toHaveTextContent(
        '?area=59.91%2C10.75%2C59.92%2C10.76',
      )
      expect(
        screen.getByRole('button', { name: 'Remove Map area' }),
      ).toBeInTheDocument()
      // The map the user pressed is gone, so focus goes to the results.
      expect(
        screen.getByRole('heading', { name: 'Sightings', level: 2 }),
      ).toHaveFocus()
    })

    it('clears the area with the other filters', async () => {
      const user = userEvent.setup()
      renderSearchPage('/?area=59.91,10.75,59.92,10.76&shape=light')

      await user.click(
        await screen.findByRole('button', { name: 'Clear filters' }),
      )

      expect(screen.getByLabelText('Current URL')).toHaveTextContent(/^$/)
    })
  })

  describe('map view', () => {
    it('shows the list until the Map button is pressed', async () => {
      const user = userEvent.setup()
      renderSearchPage('/')

      expect(
        screen.getByRole('button', { name: 'List', pressed: true }),
      ).toBeInTheDocument()
      expect(screen.queryByTestId('cluster-map')).not.toBeInTheDocument()

      await user.click(screen.getByRole('button', { name: 'Map' }))

      expect(await screen.findByTestId('cluster-map')).toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Map', pressed: true }))
      expect(screen.getByLabelText('Current URL')).toHaveTextContent(
        '?view=map',
      )
    })

    it('opens on the map from the URL with facet counts and no list page', async () => {
      const user = userEvent.setup()
      const requests = renderSearchPage('/?view=map&shape=light&q=oslo')

      const map = await screen.findByTestId('cluster-map')
      expect(screen.queryByLabelText('Sort by')).not.toBeInTheDocument()
      // The map gets the filters, once the search has been debounced.
      await waitFor(() =>
        expect(map).toHaveTextContent('"filter":{"shape":["light"]}'),
      )
      await waitFor(() =>
        expect(requests.at(-1)).toEqual({
          search: 'oslo',
          sort: 'DATE_DESC',
          first: 10,
          filter: { shape: ['light'] },
        }),
      )
      await user.click(screen.getByRole('button', { name: 'Country All' }))
      expect(
        await screen.findByRole('checkbox', { name: 'Norway (4)' }),
      ).toBeInTheDocument()
    })

    it('uses the same page size when switching between map and list views', async () => {
      const user = userEvent.setup()
      const requests = renderSearchPage('/?view=map')

      await screen.findByTestId('cluster-map')
      await waitFor(() => expect(requests.at(-1)?.first).toBe(10))
      const requestCount = requests.length

      await user.click(screen.getByRole('button', { name: 'List' }))

      expect(
        await screen.findByText('Showing 5 of 12 results'),
      ).toBeInTheDocument()
      expect(requests).toHaveLength(requestCount)
    })

    it('goes back to the list and removes view from the URL', async () => {
      const user = userEvent.setup()
      renderSearchPage('/?view=map')

      await user.click(await screen.findByRole('button', { name: 'List' }))

      expect(await screen.findByLabelText('Sort by')).toBeInTheDocument()
      expect(screen.getByLabelText('Current URL')).toHaveTextContent(/^$/)
    })
  })
})
