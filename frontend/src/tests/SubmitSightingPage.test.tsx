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
import { SIGHTINGS_QUERY } from '../graphql/queries'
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
}

function renderPage(
  mocks: MockedProviderProps['mocks'],
  cache?: InMemoryCache,
) {
  return render(
    <MockedProvider mocks={mocks} cache={cache}>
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
    // The user types the name. The mocks expect `input.country`, "no".
    ['Country *', 'Norway'],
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
  it('sends the sighting to the backend and links to the stored one', async () => {
    renderPage([
      {
        request: { query: CREATE_SIGHTING_MUTATION, variables: { input } },
        result: { data: { createSighting: created } },
      },
    ])

    fillForm()

    expect(
      await screen.findByRole('heading', { name: 'Sighting submitted' }),
    ).toBeInTheDocument()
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

    it('suggests country names for the country field', () => {
      renderWithFakeDatabase()

      // Browsers give an input with a list the combobox role, but jsdom
      // does not, so the field is found by its label.
      const field = screen.getByLabelText('Country *')
      const listId = field.getAttribute('list')
      expect(listId).toBeTruthy()
      const options = document.querySelectorAll(`#${listId} option`)
      expect(
        [...options].map((option) => option.getAttribute('value')),
      ).toContain('Norway')
    })

    it('only shows the state field for the United States', () => {
      renderWithFakeDatabase()
      const country = screen.getByLabelText('Country *')
      expect(screen.queryByLabelText('State')).not.toBeInTheDocument()

      fireEvent.change(country, { target: { value: 'United States' } })
      expect(screen.getByLabelText('State')).toBeInTheDocument()

      fireEvent.change(country, { target: { value: 'Norway' } })
      expect(screen.queryByLabelText('State')).not.toBeInTheDocument()
    })

    it('sends the state for a sighting in the United States', async () => {
      renderPage([
        {
          request: {
            query: CREATE_SIGHTING_MUTATION,
            variables: { input: { ...input, country: 'us', state: 'TX' } },
          },
          result: { data: { createSighting: created } },
        },
      ])

      fillFields()
      fireEvent.change(screen.getByLabelText('Country *'), {
        target: { value: 'United States' },
      })
      fireEvent.change(screen.getByLabelText('State'), {
        target: { value: 'TX' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Submit sighting' }))

      expect(
        await screen.findByRole('heading', { name: 'Sighting submitted' }),
      ).toBeInTheDocument()
    })

    it('does not send a hidden state after the country changes', async () => {
      // `input` has no state, so the mock only answers if none is sent.
      renderPage([
        {
          request: { query: CREATE_SIGHTING_MUTATION, variables: { input } },
          result: { data: { createSighting: created } },
        },
      ])

      fillFields()
      const country = screen.getByLabelText('Country *')
      fireEvent.change(country, { target: { value: 'United States' } })
      fireEvent.change(screen.getByLabelText('State'), {
        target: { value: 'TX' },
      })
      fireEvent.change(country, { target: { value: 'Norway' } })
      fireEvent.click(screen.getByRole('button', { name: 'Submit sighting' }))

      expect(
        await screen.findByRole('heading', { name: 'Sighting submitted' }),
      ).toBeInTheDocument()
    })

    it('sends nothing and explains when the country is not known', async () => {
      const operations = renderWithFakeDatabase()

      fillFields()
      fireEvent.change(screen.getByLabelText('Country *'), {
        target: { value: 'Narnia' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Submit sighting' }))

      const field = screen.getByLabelText('Country *')
      expect(field).toHaveAttribute('aria-invalid', 'true')
      expect(field).toHaveAccessibleDescription(
        'Choose a country from the suggestions.',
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
