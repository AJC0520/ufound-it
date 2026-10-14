import {
  MockedProvider,
  type MockedProviderProps,
} from '@apollo/client/testing/react'
import { InMemoryCache } from '@apollo/client'
import { GraphQLError } from 'graphql'
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import { CREATE_SIGHTING_MUTATION } from '../graphql/mutations'
import { SIGHTINGS_QUERY } from '../graphql/queries'
import SubmitSightingPage from '../pages/SubmitSightingPage'

// Leaflet needs a real browser layout, and the map is not under test here.
vi.mock('../components/LocationPicker', () => ({
  default: () => <div data-testid="location-picker" />,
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
  fireEvent.click(screen.getByRole('button', { name: 'Submit sighting' }))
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
})
