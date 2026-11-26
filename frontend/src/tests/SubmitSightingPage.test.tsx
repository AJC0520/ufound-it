import { ApolloProvider } from '@apollo/client/react'
import {
  MockedProvider,
  type MockedProviderProps,
} from '@apollo/client/testing/react'
import { ApolloClient, ApolloLink, InMemoryCache } from '@apollo/client'
import { GraphQLError } from 'graphql'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router'
import { delay, of } from 'rxjs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import Banner from '../components/Banner'
import { createCache } from '../graphql/client'
import { localStorageAuthStorage } from '../graphql/auth-link'
import { CREATE_SIGHTING_MUTATION } from '../graphql/mutations'
import {
  ME_QUERY,
  PLACE_SUGGESTION_QUERY,
  SHAPES_QUERY,
  SIGHTING_CLUSTERS_QUERY,
  SIGHTINGS_QUERY,
} from '../graphql/queries'
import SearchPage from '../pages/SearchPage'
import SubmitSightingPage from '../pages/SubmitSightingPage'
import { mockSightings } from './mock-sightings'

// Leaflet needs a real browser layout, and the maps are not under test here.
// The buttons stand in for clicking the map.
vi.mock('../components/LocationPicker', () => ({
  default: ({
    onPositionChange,
  }: {
    onPositionChange: (position: [number, number]) => void
  }) => (
    <div data-testid="location-picker">
      <button type="button" onClick={() => onPositionChange([63.43, 10.39])}>
        Pin Trondheim
      </button>
      <button type="button" onClick={() => onPositionChange([29.76, -95.37])}>
        Pin Houston
      </button>
    </div>
  ),
}))

// Answers like Nominatim for the two pins above, without a network.
const reverseGeocode = vi.hoisted(() => vi.fn())
vi.mock('../utils/reverse-geocode', () => ({ reverseGeocode }))

// Answers like a place search for "Roswell", without a network.
const searchPlaces = vi.hoisted(() => vi.fn())
vi.mock('../utils/place-search', () => ({ searchPlaces }))

const roswell = {
  id: '1',
  name: 'Roswell, Chaves County, New Mexico, United States',
  position: [33.3943, -104.523] as [number, number],
  place: { city: 'Roswell', state: 'NM', country: 'us' },
}
const roswellGeorgia = {
  id: '2',
  name: 'Roswell, Fulton County, Georgia, United States',
  position: [34.0232, -84.3616] as [number, number],
  place: { city: 'Roswell', state: 'GA', country: 'us' },
}

function fakeLookup([latitude]: [number, number]) {
  return Promise.resolve(
    latitude > 60
      ? { city: 'Trondheim', state: null, country: 'no' }
      : { city: 'Houston', state: 'TX', country: 'us' },
  )
}

beforeEach(() => {
  localStorageAuthStorage.clear()
  reverseGeocode.mockReset()
  reverseGeocode.mockImplementation(fakeLookup)
  searchPlaces.mockReset()
  searchPlaces.mockResolvedValue([roswell, roswellGeorgia])
})
vi.mock('../components/SightingMap', () => ({
  default: () => <div data-testid="sighting-map" />,
}))
// Some tests here open the search page, whose "On this day" has its own
// tests (HomeDiscover.test.tsx) and whose query would need a mock here.
vi.mock('../components/HomeDiscover', () => ({ default: () => null }))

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
  locationUncertain: false,
  ownedByMe: true,
  favoritedByMe: false,
}

const testUser = {
  __typename: 'User',
  id: '1',
  createdAt: '2026-10-08T13:00:00.000Z',
}

// A key made before the backend switched to SHA-256: it matches no user.
const OLD_KEY = 'old-pbkdf2-test-key'

function renderPage(
  mocks: MockedProviderProps['mocks'],
  cache?: InMemoryCache,
  shapesMock: NonNullable<MockedProviderProps['mocks']>[number] = {
    request: { query: SHAPES_QUERY },
    result: { data: { shapes: ['chevron', 'light', 'teardrop'] } },
  },
) {
  localStorageAuthStorage.setKey('existing-test-key')
  // Submitting checks that the stored key still belongs to a user.
  const meMock = {
    request: { query: ME_QUERY },
    result: { data: { me: testUser } },
    maxUsageCount: Number.POSITIVE_INFINITY,
  }
  return render(
    <MockedProvider
      mocks={[shapesMock, meMock, ...(mocks ?? [])]}
      cache={cache}
    >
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
    ['Shape *', input.shape],
    // The unit defaults to minutes: 2 minutes are 120 seconds.
    ['Duration *', '2'],
    ['City *', input.city],
    // The user types the name. The mocks expect `input.country`, "no".
    ['Country *', 'Norway'],
    ['Latitude *', String(input.latitude)],
    ['Longitude *', String(input.longitude)],
    ['Description *', input.comments],
  ]
  for (const [label, value] of fields) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  }
}

const distinctSorted = (values: (string | null)[]) =>
  [...new Set(values.filter((value) => value !== null))].sort()

const countValues = (values: (string | null)[]) => {
  const counts = new Map<string, number>()
  for (const value of values) {
    if (value) counts.set(value, (counts.get(value) ?? 0) + 1)
  }
  return [...counts].map(([value, count]) => ({ value, count }))
}

/**
 * A fake backend that behaves like the database: createSighting stores
 * the sighting with its shape and country, and later `sightings` and
 * filter option queries include it. It records the name of every request
 * except the option lists, so tests can count them. `latencyMs` delays
 * every answer like a real network.
 */
function renderWithFakeDatabase(
  initialEntry = '/submit',
  { latencyMs = 0, withAuthKey = true, authKey = 'existing-test-key' } = {},
) {
  if (withAuthKey) {
    localStorageAuthStorage.setKey(authKey)
  } else {
    localStorageAuthStorage.clear()
  }
  const operations: string[] = []
  const database = [...mockSightings]

  const link = new ApolloLink((operation) => {
    if (operation.operationName === 'Shapes') {
      return of({ data: { shapes: ['chevron', 'light', 'teardrop'] } }).pipe(
        delay(latencyMs),
      )
    }
    if (operation.operationName === 'FilterOptions') {
      return of({
        data: {
          shapes: distinctSorted(database.map((sighting) => sighting.shape)),
          countries: distinctSorted(
            database.map((sighting) => sighting.country),
          ),
        },
      }).pipe(delay(latencyMs))
    }
    operations.push(operation.operationName ?? 'unknown')

    if (operation.operationName === 'CreateSighting') {
      const { shape, country } = operation.variables.input as typeof input
      const sighting = { ...created, shape, country }
      database.unshift(sighting)
      return of({ data: { createSighting: sighting } }).pipe(delay(latencyMs))
    }

    if (operation.operationName === 'Me') {
      const known = localStorageAuthStorage.getKey() !== OLD_KEY
      return of({ data: { me: known ? testUser : null } }).pipe(
        delay(latencyMs),
      )
    }

    if (operation.operationName === 'CreateAnonymousUser') {
      return of({
        data: {
          createAnonymousUser: {
            user: testUser,
            key: 'new-test-auth-key',
          },
        },
      }).pipe(delay(latencyMs))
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
          shapeCounts: countValues(database.map((sighting) => sighting.shape)),
          countryCounts: countValues(
            database.map((sighting) => sighting.country),
          ),
          totalCount: database.length,
          totalCountCapped: false,
          suggestion: null,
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
  it('explains what shape means, to everyone and as its description', async () => {
    renderPage([])

    const shape = await screen.findByLabelText('Shape *')
    expect(shape).toHaveAccessibleDescription(/What the object looked like/)
    // Visible, not only a tooltip, so touch and keyboard users get it too.
    expect(screen.getByText(/What the object looked like/)).toBeVisible()
  })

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
      // After the help text that every shape field has.
      /Choose the closest match\. Could not load shapes\. Showing default shapes instead\.$/,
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
    await waitFor(() =>
      expect(document.title).toBe('Sighting submitted · UFOund it'),
    )
    expect(
      screen.getByRole('link', { name: 'View your sighting' }),
    ).toHaveAttribute('href', '/sightings/90001')
  })

  it('drops the cached sighting lists and map groups so the new one shows up', async () => {
    const cache = new InMemoryCache()
    const map = { query: SIGHTING_CLUSTERS_QUERY, variables: { zoom: 2 } }
    cache.writeQuery({ ...map, data: { sightingClusters: [] } })
    cache.writeQuery({
      query: SIGHTINGS_QUERY,
      data: {
        sightings: {
          edges: [],
          pageInfo: { hasNextPage: false, endCursor: null },
          shapeCounts: [],
          countryCounts: [],
          totalCount: 0,
          totalCountCapped: false,
          suggestion: null,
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
    expect(cache.readQuery(map)).toBeNull()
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

  it('rejects future dates before submitting', async () => {
    renderPage([])
    const field = screen.getByLabelText('Date and time *')

    fireEvent.change(field, { target: { value: '2099-01-01T12:00' } })
    fireEvent.blur(field)

    expect(
      await screen.findByText('The date and time cannot be in the future.'),
    ).toBeInTheDocument()
  })

  it('converts the chosen unit to seconds', async () => {
    renderPage([
      {
        request: {
          query: CREATE_SIGHTING_MUTATION,
          variables: { input: { ...input, durationSeconds: 5400 } },
        },
        result: {
          data: { createSighting: { id: '9', __typename: 'Sighting' } },
        },
      },
    ])
    fillFields()
    fireEvent.change(screen.getByLabelText('Duration *'), {
      target: { value: '1.5' },
    })
    fireEvent.change(screen.getByLabelText('Unit'), {
      target: { value: 'hours' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Submit sighting' }))

    await screen.findByRole('heading', { name: 'Sighting submitted' })
  })

  describe('place search', () => {
    function searchFor(query: string) {
      const field = screen.getByRole('combobox', { name: 'Search for a place' })
      fireEvent.change(field, { target: { value: query } })
      fireEvent.keyDown(field, { key: 'Enter' })
      return field
    }

    // The shape select has options too, so only look inside the results.
    async function findResults() {
      const list = await screen.findByRole('listbox')
      return within(list).getAllByRole('option')
    }

    function statusTexts() {
      return screen.getAllByRole('status').map((status) => status.textContent)
    }

    it('searches on Enter and announces the results', async () => {
      renderPage([])
      searchFor('Roswell')

      expect(await findResults()).toHaveLength(2)
      expect(searchPlaces).toHaveBeenCalledWith(
        'Roswell',
        expect.any(AbortSignal),
      )
      expect(statusTexts()).toContain('2 places found.')
    })

    it('does not search while typing, or submit the form on Enter', () => {
      renderPage([])
      const field = screen.getByRole('combobox', { name: 'Search for a place' })

      fireEvent.change(field, { target: { value: 'Ros' } })
      fireEvent.change(field, { target: { value: 'Roswell' } })

      expect(searchPlaces).not.toHaveBeenCalled()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('fills in the place with the arrow keys and Enter', async () => {
      renderPage([])
      const field = searchFor('Roswell')
      const results = await findResults()

      fireEvent.keyDown(field, { key: 'ArrowDown' })
      fireEvent.keyDown(field, { key: 'ArrowDown' })
      expect(field).toHaveAttribute('aria-activedescendant', results[1].id)
      fireEvent.keyDown(field, { key: 'Enter' })

      await waitFor(() =>
        expect(screen.getByLabelText('City *')).toHaveValue('Roswell'),
      )
      expect(screen.getByLabelText('Country *')).toHaveValue('United States')
      expect(screen.getByLabelText('State')).toHaveValue('GA')
      expect(screen.getByLabelText('Latitude *')).toHaveValue(34.0232)
      expect(screen.getByLabelText('Longitude *')).toHaveValue(-84.3616)
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
      expect(statusTexts()).toContain(`Location set to ${roswellGeorgia.name}.`)
      // A found place has its address, so nothing is looked up.
      expect(reverseGeocode).not.toHaveBeenCalled()
    })

    it('chooses a result by clicking it, and closes the list on Escape', async () => {
      renderPage([])
      const field = searchFor('Roswell')
      fireEvent.click((await findResults())[0])
      await waitFor(() =>
        expect(screen.getByLabelText('State')).toHaveValue('NM'),
      )

      searchFor('Roswell')
      await findResults()
      fireEvent.keyDown(field, { key: 'Escape' })
      expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    })

    // Our backend's spelling suggestion for a search Nominatim found nothing for.
    function suggestionMock(search: string, placeSuggestion: string | null) {
      return {
        request: { query: PLACE_SUGGESTION_QUERY, variables: { search } },
        result: { data: { placeSuggestion } },
      }
    }

    it('says when nothing is found and no spelling is close', async () => {
      searchPlaces.mockResolvedValue([])
      renderPage([suggestionMock('Xyzzy', null)])
      searchFor('Xyzzy')

      expect(
        await screen.findByText(
          'No places found. Try another name, or click the map.',
        ),
      ).toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: /Xyzzy/ }),
      ).not.toBeInTheDocument()
    })

    it('still says nothing was found when the suggestion fails', async () => {
      searchPlaces.mockResolvedValue([])
      renderPage([
        {
          request: {
            query: PLACE_SUGGESTION_QUERY,
            variables: { search: 'Xyzzy' },
          },
          error: new Error('Network error'),
        },
      ])
      searchFor('Xyzzy')

      expect(
        await screen.findByText(
          'No places found. Try another name, or click the map.',
        ),
      ).toBeInTheDocument()
    })

    it('suggests a spelling when nothing is found, and searches for it', async () => {
      searchPlaces.mockResolvedValueOnce([])
      renderPage([suggestionMock('Roswel', 'Roswell')])
      const field = searchFor('Roswel')

      const suggestion = await screen.findByRole('button', {
        name: 'Roswell',
      })
      // In the status line, so screen readers hear it with the message.
      expect(statusTexts()).toContain('No places found. Did you mean Roswell?')

      fireEvent.click(suggestion)

      expect(searchPlaces).toHaveBeenLastCalledWith(
        'Roswell',
        expect.any(AbortSignal),
      )
      expect(field).toHaveValue('Roswell')
      expect(field).toHaveFocus()
      expect(await findResults()).toHaveLength(2)
    })

    it('says when the search fails', async () => {
      searchPlaces.mockRejectedValue(new Error('Nominatim answered 503'))
      renderPage([])
      searchFor('Roswell')

      expect(
        await screen.findByText(
          "Couldn't search for places. Try again, or click the map.",
        ),
      ).toBeInTheDocument()
    })
  })

  describe('error summary', () => {
    it('lists each invalid field with its error, as links to the fields', () => {
      renderPage([])

      fireEvent.click(screen.getByRole('button', { name: 'Submit sighting' }))

      const summary = screen.getByRole('alert').parentElement as HTMLElement
      const links = within(summary).getAllByRole('link')
      expect(links.map((link) => link.textContent)).toEqual([
        'Date and time: Enter when you saw the object.',
        'Shape: Choose the closest shape.',
        'Duration: Enter how long it lasted, at least 1 second.',
        'City: Enter the city.',
        'Country: Enter the country.',
        'Latitude: Enter a latitude between -90 and 90.',
        'Longitude: Enter a longitude between -180 and 180.',
        'Description: Describe what you saw.',
      ])
    })

    it('moves focus to the field when a link is followed', () => {
      renderPage([])
      fireEvent.click(screen.getByRole('button', { name: 'Submit sighting' }))

      fireEvent.click(
        screen.getByRole('link', {
          name: 'Description: Describe what you saw.',
        }),
      )

      expect(screen.getByLabelText('Description *')).toHaveFocus()
    })

    it('drops a field from the list once it is fixed, and the list when empty', () => {
      renderPage([])
      fireEvent.click(screen.getByRole('button', { name: 'Submit sighting' }))

      fireEvent.change(screen.getByLabelText('City *'), {
        target: { value: 'Oslo' },
      })
      expect(
        screen.queryByRole('link', { name: 'City: Enter the city.' }),
      ).not.toBeInTheDocument()

      fillFields()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })
  })

  // Without a max, Chrome lets the year take up to six digits before it
  // moves on to the time (#300).
  it('limits the date to 1900 up to now, so the year has four digits', () => {
    renderPage([])
    const field = screen.getByLabelText('Date and time *')
    const now = new Date()

    expect(field).toHaveAttribute('min', '1900-01-01T00:00')
    expect(field.getAttribute('max')).toMatch(
      new RegExp(`^${now.getFullYear()}-\\d{2}-\\d{2}T\\d{2}:\\d{2}$`),
    )
  })

  it('rejects years before 1900 when leaving the field', async () => {
    renderPage([])
    const field = screen.getByLabelText('Date and time *')

    fireEvent.change(field, { target: { value: '1850-01-01T12:00' } })
    fireEvent.blur(field)

    expect(
      await screen.findByText('The year must be 1900 or later.'),
    ).toBeInTheDocument()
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

  it('says how long to wait when the network has sent too many sightings', async () => {
    renderPage([
      {
        request: { query: CREATE_SIGHTING_MUTATION, variables: { input } },
        result: {
          errors: [
            new GraphQLError(
              'Too many requests from your network. Try again in 12 minutes.',
              { extensions: { code: 'RATE_LIMITED', retryAfterSeconds: 700 } },
            ),
          ],
        },
      },
    ])

    fillForm()

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your sighting could not be saved. Too many requests from your network. Try again in 12 minutes.',
    )
    expect(screen.queryByText(/Check your connection/)).not.toBeInTheDocument()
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

    it('moves focus to the first invalid field after a failed submit', async () => {
      renderWithFakeDatabase()
      await waitFor(() =>
        expect(screen.getByLabelText('Shape *')).toBeEnabled(),
      )
      fireEvent.change(screen.getByLabelText('Date and time *'), {
        target: { value: input.datetime },
      })

      fireEvent.click(screen.getByRole('button', { name: 'Submit sighting' }))

      expect(screen.getByLabelText('Shape *')).toHaveFocus()
    })

    it('moves focus to the heading when the form is swapped for the confirmation and back', async () => {
      renderWithFakeDatabase()
      fillForm()

      const confirmation = await screen.findByRole('heading', {
        name: 'Sighting submitted',
      })
      expect(confirmation).toHaveFocus()

      fireEvent.click(screen.getByRole('button', { name: 'Submit another' }))
      expect(
        screen.getByRole('heading', { name: 'Report a sighting' }),
      ).toHaveFocus()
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
      expect(operations).toEqual(['Me', 'CreateSighting'])
    })

    it('replaces a stored key that matches no user before submitting', async () => {
      const operations = renderWithFakeDatabase('/submit', { authKey: OLD_KEY })

      fillForm()

      expect(
        await screen.findByRole('heading', { name: 'Sighting submitted' }),
      ).toBeInTheDocument()
      expect(operations).toEqual([
        'Me',
        'CreateAnonymousUser',
        'CreateSighting',
      ])
      expect(localStorageAuthStorage.getKey()).toBe('new-test-auth-key')
    })

    it('does not create a user on a visit or an invalid submission', () => {
      const operations = renderWithFakeDatabase('/submit', {
        withAuthKey: false,
      })

      expect(operations).toEqual([])
      expect(localStorageAuthStorage.getKey()).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Submit sighting' }))
      expect(
        screen.getByText('Please correct the highlighted fields.'),
      ).toBeInTheDocument()
      expect(operations).toEqual([])
      expect(localStorageAuthStorage.getKey()).toBeNull()
    })

    it('creates one user and one sighting when the first submission is clicked twice', async () => {
      const operations = renderWithFakeDatabase('/submit', {
        withAuthKey: false,
        latencyMs: 50,
      })

      await waitFor(() =>
        expect(screen.getByLabelText('Shape *')).toBeEnabled(),
      )
      fillFields()
      const button = screen.getByRole('button', { name: 'Submit sighting' })
      fireEvent.click(button)
      fireEvent.click(button)

      expect(
        await screen.findByRole('heading', { name: 'Sighting submitted' }),
      ).toBeInTheDocument()
      expect(operations).toEqual(['CreateAnonymousUser', 'CreateSighting'])
      expect(localStorageAuthStorage.getKey()).toBe('new-test-auth-key')
    })

    it('creates and stores an anonymous key before the first sighting submission', async () => {
      const operations = renderWithFakeDatabase('/submit', {
        withAuthKey: false,
      })

      fillForm()

      expect(
        await screen.findByRole('heading', { name: 'Sighting submitted' }),
      ).toBeInTheDocument()
      expect(operations).toEqual(['CreateAnonymousUser', 'CreateSighting'])
      expect(localStorageAuthStorage.getKey()).toBe('new-test-auth-key')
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
        screen.getByRole('link', { name: 'trondheim, Norway' }),
      ).toBeInTheDocument()
    })

    // The form only offers shapes already in the database, so a new
    // country is how a report adds a filter option.
    it('offers a new country as a filter afterwards', async () => {
      const user = userEvent.setup()
      renderWithFakeDatabase('/')
      // The filter options have been loaded and are now in Apollo's cache.
      const countryFilter = screen.getByRole('group', { name: 'Country' })
      await user.click(
        within(countryFilter).getByRole('button', { name: 'Country All' }),
      )
      await within(countryFilter).findByRole('checkbox', { name: 'Norway (4)' })
      expect(
        within(countryFilter).queryByRole('checkbox', { name: /Sweden/ }),
      ).not.toBeInTheDocument()

      fireEvent.click(screen.getByRole('link', { name: 'Report a sighting' }))
      fillFields()
      fireEvent.change(screen.getByLabelText('Country *'), {
        target: { value: 'Sweden' },
      })
      fireEvent.click(screen.getByRole('button', { name: 'Submit sighting' }))
      await screen.findByRole('heading', { name: 'Sighting submitted' })

      fireEvent.click(screen.getByRole('link', { name: 'Back to sightings' }))

      await user.click(
        within(screen.getByRole('group', { name: 'Country' })).getByRole(
          'button',
          {
            name: 'Country All',
          },
        ),
      )
      expect(
        await within(screen.getByRole('group', { name: 'Country' })).findByRole(
          'checkbox',
          {
            name: 'Sweden (1)',
          },
        ),
      ).toBeInTheDocument()
    })
  })

  describe('filling in the place from the map', () => {
    const pin = (place: string) =>
      fireEvent.click(screen.getByRole('button', { name: `Pin ${place}` }))

    it('fills in the city and country, and says while it looks up', async () => {
      renderWithFakeDatabase()

      pin('Trondheim')

      expect(screen.getByText('Looking up the place…')).toBeInTheDocument()
      await waitFor(() =>
        expect(screen.getByLabelText('City *')).toHaveValue('Trondheim'),
      )
      expect(screen.getByLabelText('Country *')).toHaveValue('Norway')
      expect(
        screen.queryByText('Looking up the place…'),
      ).not.toBeInTheDocument()
      expect(reverseGeocode).toHaveBeenCalledTimes(1)
    })

    it('fills in the state in the United States', async () => {
      renderWithFakeDatabase()

      pin('Houston')

      await waitFor(() =>
        expect(screen.getByLabelText('State')).toHaveValue('TX'),
      )
      expect(screen.getByLabelText('Country *')).toHaveValue('United States')
    })

    it('replaces what the user changed after the last pin', async () => {
      renderWithFakeDatabase()
      pin('Trondheim')
      await waitFor(() =>
        expect(screen.getByLabelText('Country *')).toHaveValue('Norway'),
      )
      fireEvent.change(screen.getByLabelText('Country *'), {
        target: { value: 'Sweden' },
      })

      pin('Houston')

      await waitFor(() =>
        expect(screen.getByLabelText('Country *')).toHaveValue('United States'),
      )
      expect(screen.getByLabelText('City *')).toHaveValue('Houston')
    })

    it('replaces what the user typed before pinning', async () => {
      renderWithFakeDatabase()
      fireEvent.change(screen.getByLabelText('City *'), {
        target: { value: 'Byneset' },
      })

      pin('Trondheim')

      await waitFor(() =>
        expect(screen.getByLabelText('City *')).toHaveValue('Trondheim'),
      )
      expect(screen.getByLabelText('Country *')).toHaveValue('Norway')
    })

    it('lets the user edit the fields after a pin', async () => {
      renderWithFakeDatabase()
      pin('Trondheim')
      await waitFor(() =>
        expect(screen.getByLabelText('City *')).toHaveValue('Trondheim'),
      )

      fireEvent.change(screen.getByLabelText('City *'), {
        target: { value: 'Byneset' },
      })

      expect(screen.getByLabelText('City *')).toHaveValue('Byneset')
    })

    it('replaces what an earlier pin filled in', async () => {
      renderWithFakeDatabase()

      pin('Trondheim')
      await waitFor(() =>
        expect(screen.getByLabelText('City *')).toHaveValue('Trondheim'),
      )
      pin('Houston')

      await waitFor(() =>
        expect(screen.getByLabelText('City *')).toHaveValue('Houston'),
      )
      expect(screen.getByLabelText('Country *')).toHaveValue('United States')
    })

    it('ignores a slow answer for an earlier pin', async () => {
      let answerTrondheim: (place: unknown) => void = () => {}
      reverseGeocode.mockImplementationOnce(
        () => new Promise((resolve) => (answerTrondheim = resolve)),
      )
      renderWithFakeDatabase()

      pin('Trondheim')
      pin('Houston')
      await waitFor(() =>
        expect(screen.getByLabelText('City *')).toHaveValue('Houston'),
      )
      answerTrondheim({ city: 'Trondheim', state: null, country: 'no' })

      // The first lookup was cancelled, and its late answer changes nothing.
      const firstSignal: AbortSignal = reverseGeocode.mock.calls[0][1]
      expect(firstSignal.aborted).toBe(true)
      await new Promise((resolve) => setTimeout(resolve, 50))
      expect(screen.getByLabelText('City *')).toHaveValue('Houston')
    })

    it('asks the user to fill in the fields if the lookup fails, and still submits', async () => {
      reverseGeocode.mockRejectedValue(new Error('Nominatim is down'))
      renderPage([
        {
          request: { query: CREATE_SIGHTING_MUTATION, variables: { input } },
          result: { data: { createSighting: created } },
        },
      ])

      pin('Trondheim')

      expect(
        await screen.findByText(
          "Couldn't find the place. Fill in the fields manually.",
        ),
      ).toBeInTheDocument()
      fillForm()
      expect(
        await screen.findByRole('heading', { name: 'Sighting submitted' }),
      ).toBeInTheDocument()
    })

    it('empties the fields and asks the user to fill them in where no place is found', async () => {
      renderWithFakeDatabase()
      pin('Houston')
      await waitFor(() =>
        expect(screen.getByLabelText('State')).toHaveValue('TX'),
      )
      fireEvent.change(screen.getByLabelText('City *'), {
        target: { value: 'Pasadena' },
      })
      // Pinning the sea, where Nominatim has no place.
      reverseGeocode.mockResolvedValue(null)

      pin('Trondheim')

      expect(
        await screen.findByText(
          "Couldn't find the place. Fill in the fields manually.",
        ),
      ).toBeInTheDocument()
      expect(screen.getByLabelText('City *')).toHaveValue('')
      expect(screen.getByLabelText('Country *')).toHaveValue('')
      expect(screen.queryByLabelText('State')).not.toBeInTheDocument()
    })

    it('asks only for the city when the pin finds the country but not the city', async () => {
      renderWithFakeDatabase()
      reverseGeocode.mockResolvedValue({
        city: null,
        state: null,
        country: 'no',
      })

      pin('Trondheim')

      expect(
        await screen.findByText("Couldn't find the city. Fill it in yourself."),
      ).toBeInTheDocument()
      expect(screen.getByLabelText('Country *')).toHaveValue('Norway')
      expect(screen.getByLabelText('City *')).toHaveValue('')
      // Marked for phones, where it is shown under the map.
      expect(
        screen.getByLabelText('City *').closest('.submit-sighting__field'),
      ).toHaveClass('submit-sighting__place-field--missing')
      expect(
        screen.getByLabelText('Country *').closest('.submit-sighting__field'),
      ).not.toHaveClass('submit-sighting__place-field--missing')

      // Typing the city keeps the field, so it doesn't vanish mid-word.
      fireEvent.change(screen.getByLabelText('City *'), {
        target: { value: 'Byneset' },
      })
      expect(
        screen.getByLabelText('City *').closest('.submit-sighting__field'),
      ).toHaveClass('submit-sighting__place-field--missing')
    })

    it('keeps the fields when the lookup fails', async () => {
      reverseGeocode.mockRejectedValue(new Error('Nominatim is down'))
      renderWithFakeDatabase()
      fireEvent.change(screen.getByLabelText('City *'), {
        target: { value: 'Byneset' },
      })

      pin('Trondheim')

      await screen.findByText(
        "Couldn't find the place. Fill in the fields manually.",
      )
      expect(screen.getByLabelText('City *')).toHaveValue('Byneset')
    })

    it('does not look up typed coordinates', () => {
      renderWithFakeDatabase()

      fillFields()

      expect(reverseGeocode).not.toHaveBeenCalled()
    })
  })
})
