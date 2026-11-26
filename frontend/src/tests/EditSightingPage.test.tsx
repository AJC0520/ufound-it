import {
  MockedProvider,
  type MockedProviderProps,
} from '@apollo/client/testing/react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { GraphQLError } from 'graphql'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { localStorageAuthStorage } from '../graphql/auth-link'
import { createCache } from '../graphql/client'
import { UPDATE_SIGHTING_MUTATION } from '../graphql/mutations'
import {
  PROFILE_QUERY,
  SHAPES_QUERY,
  SIGHTING_CLUSTERS_QUERY,
  SIGHTING_QUERY,
} from '../graphql/queries'
import EditSightingPage from '../pages/EditSightingPage'
import { mockSightings, userSightingPage } from './mock-sightings'

vi.mock('../components/LocationPicker', () => ({
  default: () => <div data-testid="location-picker" />,
}))

const original = {
  ...mockSightings[3],
  __typename: 'Sighting',
  id: '50',
  datetime: '2024-03-10T21:15:00',
  city: 'Trondheim',
  state: null,
  country: 'no',
  shape: 'light',
  durationSeconds: 120,
  comments: 'Original report.',
  latitude: 63.43,
  longitude: 10.39,
  ownedByMe: true,
  favoritedByMe: false,
  userSubmitted: true,
}
const loaded = {
  request: { query: SIGHTING_QUERY, variables: { id: '50' } },
  result: { data: { sighting: original } },
}
const input = {
  datetime: original.datetime,
  city: 'Oslo',
  state: null,
  country: 'no',
  shape: 'light',
  durationSeconds: 90,
  comments: 'Edited report.',
  latitude: 63.43,
  longitude: 10.39,
}
const updated = {
  ...original,
  city: 'oslo',
  durationSeconds: 90,
  comments: 'Edited report.',
}
const saved = {
  request: { query: UPDATE_SIGHTING_MUTATION, variables: { id: '50', input } },
  result: { data: { updateSighting: updated } },
}

/** Stands in for the profile, and shows the state the edit page sent. */
function ProfileStub() {
  const { state } = useLocation()
  return <h1>Profile {JSON.stringify(state)}</h1>
}

function renderEdit(
  mocks: MockedProviderProps['mocks'],
  cache = createCache(),
) {
  return render(
    <MockedProvider
      mocks={[
        {
          request: { query: SHAPES_QUERY },
          result: { data: { shapes: ['light', 'triangle'] } },
        },
        ...(mocks ?? []),
      ]}
      cache={cache}
    >
      <MemoryRouter initialEntries={['/sightings/50/edit']}>
        <Routes>
          <Route path="/sightings/:id/edit" element={<EditSightingPage />} />
          <Route path="/profile" element={<ProfileStub />} />
        </Routes>
      </MemoryRouter>
    </MockedProvider>,
  )
}

async function changeReport() {
  await screen.findByLabelText('Description *')
  await waitFor(() => expect(screen.getByLabelText('Shape *')).toBeEnabled())
  fireEvent.change(screen.getByLabelText('City *'), {
    target: { value: 'Oslo' },
  })
  fireEvent.change(screen.getByLabelText('Duration *'), {
    target: { value: '90' },
  })
  fireEvent.change(screen.getByLabelText('Description *'), {
    target: { value: 'Edited report.' },
  })
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
}

beforeEach(() => localStorageAuthStorage.setKey('owner-test-key'))

describe('EditSightingPage', () => {
  it('prefills the existing report including its country, coordinates, and duration unit', async () => {
    renderEdit([loaded])
    expect(await screen.findByLabelText('Description *')).toHaveValue(
      'Original report.',
    )
    expect(screen.getByLabelText('City *')).toHaveValue('Trondheim')
    expect(screen.getByLabelText('Country *')).toHaveValue('Norway')
    expect(screen.getByLabelText('Duration *')).toHaveValue(120)
    expect(screen.getByLabelText('Unit')).toHaveValue('seconds')
    expect(screen.getByLabelText('Latitude *')).toHaveValue(63.43)
    expect(screen.getByRole('heading', { name: 'Edit sighting' })).toHaveFocus()
  })

  it('saves through updateSighting and updates cached profile and detail data without creating a user', async () => {
    const cache = createCache()
    const user = {
      __typename: 'User',
      id: '41',
      createdAt: '2026-01-01T00:00:00.000Z',
      sightings: userSightingPage([original]),
    }
    cache.writeQuery({
      query: PROFILE_QUERY,
      data: { me: user },
    })
    renderEdit([loaded, saved], cache)
    await changeReport()
    // A saved edit ends on the profile, which shows the message.
    expect(
      await screen.findByRole('heading', { name: /^Profile/ }),
    ).toHaveTextContent('"sightingUpdated":true')
    expect(
      cache.readQuery({ query: SIGHTING_QUERY, variables: { id: '50' } })
        ?.sighting?.comments,
    ).toBe('Edited report.')
    expect(
      cache.readQuery({ query: PROFILE_QUERY })?.me?.sightings.edges[0].node
        .city,
    ).toBe('oslo')
    expect(localStorageAuthStorage.getKey()).toBe('owner-test-key')
  })

  it('drops the cached map groups so the edited sighting shows where it is now', async () => {
    const cache = createCache()
    const map = { query: SIGHTING_CLUSTERS_QUERY, variables: { zoom: 2 } }
    cache.writeQuery({
      ...map,
      data: {
        sightingClusters: [
          {
            latitude: 63.43,
            longitude: 10.39,
            count: 1,
            sightingId: '50',
            city: 'Trondheim',
            state: null,
            country: 'no',
            exact: true,
          },
        ],
      },
    })
    renderEdit([loaded, saved], cache)
    await changeReport()
    await screen.findByRole('heading', { name: /^Profile/ })
    expect(cache.readQuery(map)).toBeNull()
  })

  it('rejects editing without a key without creating another user', () => {
    localStorageAuthStorage.clear()
    renderEdit([])
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Only the browser that submitted',
    )
    expect(
      screen.queryByRole('button', { name: 'Save changes' }),
    ).not.toBeInTheDocument()
    expect(localStorageAuthStorage.getKey()).toBeNull()
  })

  it("does not open a form for another user's sighting", async () => {
    renderEdit([
      {
        ...loaded,
        result: { data: { sighting: { ...original, ownedByMe: false } } },
      },
    ])
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Only the browser that submitted',
    )
    expect(screen.queryByLabelText('Description *')).not.toBeInTheDocument()
  })

  it('handles a missing sighting without opening an empty form', async () => {
    renderEdit([{ ...loaded, result: { data: { sighting: null } } }])
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByLabelText('Description *')).not.toBeInTheDocument()
  })

  it('can retry loading after a network error', async () => {
    renderEdit([
      { request: loaded.request, error: new Error('Offline') },
      loaded,
    ])
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load this sighting',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(await screen.findByLabelText('Description *')).toHaveValue(
      'Original report.',
    )
  })

  it('shows server field errors while keeping the entered values', async () => {
    renderEdit([
      loaded,
      {
        request: saved.request,
        result: {
          errors: [
            new GraphQLError('Invalid', {
              extensions: {
                code: 'BAD_USER_INPUT',
                fieldErrors: [{ field: 'city', message: 'City is too long.' }],
              },
            }),
          ],
        },
      },
    ])
    await changeReport()
    await waitFor(() =>
      expect(screen.getByLabelText('City *')).toHaveAttribute(
        'aria-invalid',
        'true',
      ),
    )
    expect(screen.getByLabelText('City *')).toHaveValue('Oslo')
    expect(screen.getByLabelText('City *')).toHaveFocus()
  })

  it('preserves the form when the server rejects an edit with FORBIDDEN', async () => {
    renderEdit([
      loaded,
      {
        request: saved.request,
        result: {
          errors: [
            new GraphQLError('Forbidden', {
              extensions: { code: 'FORBIDDEN' },
            }),
          ],
        },
      },
    ])
    await changeReport()
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your sighting could not be saved.',
    )
    expect(screen.getByLabelText('Description *')).toHaveValue('Edited report.')
  })
})
