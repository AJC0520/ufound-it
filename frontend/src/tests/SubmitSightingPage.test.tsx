import { ApolloProvider } from '@apollo/client/react'
import {
  MockedProvider,
  type MockedProviderProps,
} from '@apollo/client/testing/react'
import { ApolloClient, ApolloLink, InMemoryCache } from '@apollo/client'
import { GraphQLError } from 'graphql'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { delay, of } from 'rxjs'
import { describe, expect, it, vi } from 'vitest'
import Banner from '../components/Banner'
import { createCache } from '../graphql/client'
import { CREATE_SIGHTING_MUTATION } from '../graphql/mutations'
import { SHAPES_QUERY, SIGHTINGS_QUERY } from '../graphql/queries'
import SearchPage from '../pages/SearchPage'
import SubmitSightingPage from '../pages/SubmitSightingPage'
import { mockSightings } from './mock-sightings'

// Leaflet needs a real browser layout, and the maps are not under test here.
vi.mock('../components/LocationPicker', () => ({
  default: () => <div data-testid="location-picker" />,
}))
vi.mock('../components/SightingMap', () => ({
  default: () => <div data-testid="sighting-map" />,
}))

const input = {
  datetime: '2024-03-10T21:15',
  city: 'Trondheim',
  state: null,
  country: 'no',
  shape: 'light',
  durationSeconds: 120,
  comments: 'Bright light over the fjord.',
  latitude: 63.43,
  longitude: 10.39,
}

const created = {
  __typename: 'Sighting',
  id: '90001',
  datetime: '2024-03-10T21:15:00',
  city: 'trondheim',
  state: null,
  country: 'no',
  shape: 'light',
  durationSeconds: 120,
  comments: 'Bright light over the fjord.',
  datePosted: '2026-10-08T13:00:00',
  latitude: 63.43,
  longitude: 10.39,
  userSubmitted: true,
}

function renderPage(
  mocks: MockedProviderProps['mocks'],
  cache?: InMemoryCache,
  shapesMock: NonNullable<MockedProviderProps['mocks']>[number] = {
    request: { query: SHAPES_QUERY },
    result: { data: { shapes: ['chevron', 'light', 'teardrop'] } },
  },
) {
  return render(
    <MockedProvider mocks={[shapesMock, ...(mocks ?? [])]} cache={cache}>
      <MemoryRouter>
        <SubmitSightingPage />
      </MemoryRouter>
    </MockedProvider>,
  )
}

function fillForm() {
  fillFields()
  fireEvent.click(screen.getByRole('button', { name: 'Submit sighting' }))
}

function fillFields() {
  const fields: [string, string][] = [
    ['Date and time *', input.datetime],
    ['City *', input.city],
    ['Country code *', input.country],
    ['Shape *', input.shape],
    ['Duration in seconds *', String(input.durationSeconds)],
    ['Latitude *', String(input.latitude)],
    ['Longitude *', String(input.longitude)],
    ['Description *', input.comments],
  ]
  for (const [label, value] of fields) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  }
}

/**
 * A fake backend that behaves like the database: createSighting stores
 * the sighting, and later `sightings` queries return it first. It records
 * the name of every request, so tests can count them. `latencyMs` delays
 * every answer like a real network.
 */
function renderWithFakeDatabase(
  initialEntry = '/submit',
  { latencyMs = 0 } = {},
) {
  const operations: string[] = []
  const database = [...mockSightings]

  const link = new ApolloLink((operation) => {
    if (operation.operationName === 'Shapes') {
      return of({ data: { shapes: ['chevron', 'light', 'teardrop'] } }).pipe(
        delay(latencyMs),
      )
    }
    operations.push(operation.operationName ?? 'unknown')

    if (operation.operationName === 'CreateSighting') {
      database.unshift(created)
      return of({ data: { createSighting: created } }).pipe(delay(latencyMs))
    }

    return of({
      data: {
        sightings: {
          __typename: 'SightingConnection',
          edges: database.map((node) => ({
            __typename: 'SightingEdge',
            cursor: node.id,
            node: { __typename: 'Sighting', ...node },
          })),
          pageInfo: {
            __typename: 'PageInfo',
            hasNextPage: false,
            endCursor: null,
          },
          totalCount: database.length,
        },
      },
    }).pipe(delay(latencyMs))
  })
  const client = new ApolloClient({ link, cache: createCache() })

  render(
    <ApolloProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Banner />
        <Routes>
          <Route path="/" element={<SearchPage />} />
          <Route path="/submit" element={<SubmitSightingPage />} />
        </Routes>
      </MemoryRouter>
    </ApolloProvider>,
  )
  return operations
}

describe('SubmitSightingPage', () => {
  it('shows and submits shapes returned by the API rather than the fallback list', async () => {
    renderPage([
      {
        request: {
          query: CREATE_SIGHTING_MUTATION,
          variables: { input: { ...input, shape: 'teardrop' } },
        },
        result: { data: { createSighting: { ...created, shape: 'teardrop' } } },
      },
    ])

    expect(await screen.findByRole('option', { name: 'teardrop' })).toHaveValue(
      'teardrop',
    )
    expect(
      screen.queryByRole('option', { name: 'circle' }),
    ).not.toBeInTheDocument()
    fillFields()
    fireEvent.change(screen.getByLabelText('Shape *'), {
      target: { value: 'teardrop' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Submit sighting' }))
    expect(
      await screen.findByRole('heading', { name: 'Sighting submitted' }),
    ).toBeInTheDocument()
  })

  it('can submit with fallback shapes when the shapes query fails', async () => {
    renderPage(
      [
        {
          request: { query: CREATE_SIGHTING_MUTATION, variables: { input } },
          result: { data: { createSighting: created } },
        },
      ],
      undefined,
      { request: { query: SHAPES_QUERY }, error: new Error('Network down') },
    )

    await screen.findByText(/Showing default shapes instead/)
    expect(screen.getByLabelText('Shape *')).toBeEnabled()
    expect(screen.getByLabelText('Shape *')).toHaveAccessibleDescription(
      'Could not load shapes. Showing default shapes instead.',
    )
    expect(screen.getByRole('option', { name: 'circle' })).toBeInTheDocument()
    fillForm()
    expect(
      await screen.findByRole('heading', { name: 'Sighting submitted' }),
    ).toBeInTheDocument()
  })

  it('uses fallback shapes when the API returns no shapes', async () => {
    renderPage([], undefined, {
      request: { query: SHAPES_QUERY },
      result: { data: { shapes: [] } },
    })
    await screen.findByText(/Showing default shapes instead/)
    expect(screen.getByRole('option', { name: 'light' })).toHaveValue('light')
    expect(screen.getByLabelText('Shape *')).toBeEnabled()
  })

  it('sends the sighting to the backend and links to the stored one', async () => {
    renderPage([
      {
        request: { query: CREATE_SIGHTING_MUTATION, variables: { input } },
        result: { data: { createSighting: created } },
      },
    ])

    expect(document.title).toBe('Report a sighting · UFOund it')
    fillForm()

    expect(
      await screen.findByRole('heading', { name: 'Sighting submitted' }),
    ).toBeInTheDocument()
    expect(document.title).toBe('Sighting submitted · UFOund it')
    expect(
      screen.getByRole('link', { name: 'View your sighting' }),
    ).toHaveAttribute('href', '/sightings/90001')
  })

  it('drops the cached sighting lists so the new one shows up', async () => {
    const cache = new InMemoryCache()
    cache.writeQuery({
      query: SIGHTINGS_QUERY,
      data: {
        sightings: {
          edges: [],
          pageInfo: { hasNextPage: false, endCursor: null },
          totalCount: 0,
        },
      },
    })
    renderPage(
      [
        {
          request: { query: CREATE_SIGHTING_MUTATION, variables: { input } },
          result: { data: { createSighting: created } },
        },
      ],
      cache,
    )

    fillForm()

    await screen.findByRole('heading', { name: 'Sighting submitted' })
    expect(cache.extract().ROOT_QUERY).not.toHaveProperty('sightings')
  })

  it('shows field errors returned by the server next to the field', async () => {
    renderPage([
      {
        request: { query: CREATE_SIGHTING_MUTATION, variables: { input } },
        result: {
          errors: [
            new GraphQLError('The sighting has invalid fields.', {
              extensions: {
                code: 'BAD_USER_INPUT',
                fieldErrors: [
                  {
                    field: 'datetime',
                    message: 'datetime cannot be in the future.',
                  },
                ],
              },
            }),
          ],
        },
      },
    ])

    fillForm()

    expect(
      await screen.findByText('datetime cannot be in the future.'),
    ).toBeInTheDocument()
    expect(screen.getByLabelText('Date and time *')).toHaveAttribute(
      'aria-invalid',
      'true',
    )
  })

  it('shows a general message when the request fails', async () => {
    renderPage([
      {
        request: { query: CREATE_SIGHTING_MUTATION, variables: { input } },
        error: new Error('Network down'),
      },
    ])

    fillForm()

    expect(await screen.findByText(/could not be saved/)).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Submit sighting' }),
    ).toBeEnabled()
  })

  describe('wanted behavior', () => {
    it('sends nothing when required fields are missing, and links each error to its field', async () => {
      const operations = renderWithFakeDatabase()

      fireEvent.click(screen.getByRole('button', { name: 'Submit sighting' }))

      expect(screen.getByRole('alert')).toHaveTextContent(
        'Please correct the highlighted fields.',
      )
      expect(screen.getByLabelText('City *')).toHaveAccessibleDescription(
        'Enter the city.',
      )
      expect(screen.getByLabelText('Date and time *')).toHaveAttribute(
        'aria-invalid',
        'true',
      )
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(operations).toEqual([])
    })

    it('removes the error summary once every highlighted field is fixed', () => {
      renderWithFakeDatabase()
      fireEvent.click(screen.getByRole('button', { name: 'Submit sighting' }))
      expect(
        screen.getByText('Please correct the highlighted fields.'),
      ).toBeInTheDocument()

      fillFields()

      expect(screen.getByLabelText('City *')).toHaveAttribute(
        'aria-invalid',
        'false',
      )
      expect(
        screen.queryByText('Please correct the highlighted fields.'),
      ).not.toBeInTheDocument()
    })

    it('sends one request when the submit button is clicked twice', async () => {
      const operations = renderWithFakeDatabase('/submit', { latencyMs: 50 })

      fillFields()
      const button = screen.getByRole('button', { name: 'Submit sighting' })
      fireEvent.click(button)
      fireEvent.click(button)

      expect(
        await screen.findByRole('heading', { name: 'Sighting submitted' }),
      ).toBeInTheDocument()
      expect(operations).toEqual(['CreateSighting'])
    })

    it('shows the submitted sighting in the search list afterwards', async () => {
      renderWithFakeDatabase('/')
      // The list has been loaded and is now in Apollo's cache.
      await screen.findByText('12 results')

      fireEvent.click(screen.getByRole('link', { name: 'Report a sighting' }))
      fillForm()
      await screen.findByRole('heading', { name: 'Sighting submitted' })

      fireEvent.click(screen.getByRole('link', { name: 'Back to sightings' }))

      await waitFor(() =>
        expect(screen.getByText('13 results')).toBeInTheDocument(),
      )
      expect(
        screen.getByRole('link', { name: 'trondheim, NO' }),
      ).toBeInTheDocument()
    })
  })
})
