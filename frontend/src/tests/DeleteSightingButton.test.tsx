import {
  MockedProvider,
  type MockedProviderProps,
} from '@apollo/client/testing/react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { GraphQLError } from 'graphql'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DeleteSightingButton from '../components/DeleteSightingButton'
import { createCache } from '../graphql/client'
import { DELETE_SIGHTING_MUTATION } from '../graphql/mutations'
import {
  PROFILE_QUERY,
  SIGHTINGS_QUERY,
  SIGHTING_QUERY,
} from '../graphql/queries'
import { mockSightings, userSightingPage } from './mock-sightings'

const sighting = {
  ...mockSightings[3],
  __typename: 'Sighting',
  id: '50',
  ownedByMe: true,
  userSubmitted: true,
}
const other = { ...mockSightings[2], __typename: 'Sighting' }
const request = {
  query: DELETE_SIGHTING_MUTATION,
  variables: { id: sighting.id },
}
const deleted = { request, result: { data: { deleteSighting: sighting.id } } }

function cachedReports() {
  const cache = createCache()
  const user = {
    __typename: 'User',
    id: '41',
    username: 'anonymous_deleter',
    email: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    sightings: userSightingPage([sighting, other]),
  }
  const connection = {
    __typename: 'SightingConnection',
    edges: [sighting, other].map((node) => ({
      __typename: 'SightingEdge',
      cursor: node.id,
      node,
    })),
    pageInfo: {
      __typename: 'PageInfo',
      hasNextPage: false,
      endCursor: other.id,
    },
    shapeCounts: [],
    countryCounts: [],
    totalCount: 2,
    totalCountCapped: false,
  }
  cache.writeQuery({ query: PROFILE_QUERY, data: { me: user } })
  cache.writeQuery({
    query: SIGHTING_QUERY,
    variables: { id: sighting.id },
    data: { sighting },
  })
  cache.writeQuery({ query: SIGHTINGS_QUERY, data: { sightings: connection } })
  return cache
}

function profileIds(cache: ReturnType<typeof createCache>) {
  return cache
    .readQuery({ query: PROFILE_QUERY })
    ?.me?.sightings.edges.map((edge) => edge.node.id)
}

function renderDelete(
  mocks: MockedProviderProps['mocks'],
  cache = cachedReports(),
  owned = true,
) {
  const onDeleted = vi.fn()
  render(
    <MockedProvider mocks={mocks} cache={cache}>
      <DeleteSightingButton
        sighting={{ ...sighting, ownedByMe: owned }}
        onDeleted={onDeleted}
      />
    </MockedProvider>,
  )
  return { cache, onDeleted }
}

beforeEach(() => vi.spyOn(window, 'confirm').mockReturnValue(true))
afterEach(() => vi.restoreAllMocks())

describe('DeleteSightingButton', () => {
  it("does not show a delete action for another user's sighting", () => {
    renderDelete([], undefined, false)
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it('asks for confirmation before deleting and leaves all data intact on cancel', () => {
    vi.mocked(window.confirm).mockReturnValue(false)
    const result = vi.fn(() => deleted.result)
    const { cache, onDeleted } = renderDelete([{ request, result }])
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Delete sighting in Trondheim, Norway',
      }),
    )
    expect(window.confirm).toHaveBeenCalledWith(
      'Delete your sighting in Trondheim, Norway? This cannot be undone.',
    )
    expect(result).not.toHaveBeenCalled()
    expect(onDeleted).not.toHaveBeenCalled()
    expect(profileIds(cache)).toEqual([sighting.id, other.id])
  })

  it('removes only the deleted entity from profile/detail caches and invalidates search results', async () => {
    const { cache, onDeleted } = renderDelete([deleted])
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Delete sighting in Trondheim, Norway',
      }),
    )
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
    expect(profileIds(cache)).toEqual([other.id])
    expect(
      cache.readQuery({ query: PROFILE_QUERY })?.me?.sightings.totalCount,
    ).toBe(1)
    expect(
      cache.readQuery({
        query: SIGHTING_QUERY,
        variables: { id: sighting.id },
      }),
    ).toBeNull()
    expect(cache.readQuery({ query: SIGHTINGS_QUERY })).toBeNull()
    expect(cache.extract()[`Sighting:${sighting.id}`]).toBeUndefined()
    expect(cache.extract()[`Sighting:${other.id}`]).toBeDefined()
  })

  it('sends one delete request for repeated clicks while the request is pending', async () => {
    const result = vi.fn(() => deleted.result)
    const { onDeleted } = renderDelete([{ request, result, delay: 50 }])
    const button = screen.getByRole('button', {
      name: 'Delete sighting in Trondheim, Norway',
    })
    fireEvent.click(button)
    fireEvent.click(button)
    expect(button).toHaveAttribute('aria-disabled', 'true')
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
    expect(result).toHaveBeenCalledTimes(1)
    expect(window.confirm).toHaveBeenCalledTimes(1)
  })

  it('keeps the sighting and exposes a retryable error when the server rejects deletion', async () => {
    const { cache, onDeleted } = renderDelete([
      {
        request,
        result: {
          errors: [
            new GraphQLError('Forbidden', {
              extensions: { code: 'FORBIDDEN' },
            }),
          ],
        },
      },
      deleted,
    ])
    const button = screen.getByRole('button', {
      name: 'Delete sighting in Trondheim, Norway',
    })
    fireEvent.click(button)
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not delete your sighting.',
    )
    expect(profileIds(cache)).toEqual([sighting.id, other.id])
    expect(onDeleted).not.toHaveBeenCalled()
    fireEvent.click(button)
    await waitFor(() => expect(onDeleted).toHaveBeenCalledTimes(1))
  })
})
