import { ApolloClient, ApolloLink } from '@apollo/client'
import { ApolloProvider, useQuery } from '@apollo/client/react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { delay, of, throwError } from 'rxjs'
import { beforeEach, describe, expect, it } from 'vitest'
import { FavoriteButton } from '../components/FavoriteButton'
import { localStorageAuthStorage } from '../graphql/auth-link'
import { createCache } from '../graphql/client'
import { SIGHTING_QUERY } from '../graphql/queries'
import { mockSightings } from './mock-sightings'

const sighting = { ...mockSightings[0], __typename: 'Sighting' }

// Reads the sighting from the cache like a page does, so the button shows
// what the cache says and changes when it is updated.
function Page({ describedBy }: { describedBy?: string }) {
  const { data } = useQuery(SIGHTING_QUERY, { variables: { id: sighting.id } })
  return data?.sighting ? (
    <>
      <h2 id="title">Seattle, USA</h2>
      <FavoriteButton sighting={data.sighting} describedBy={describedBy} />
    </>
  ) : null
}

/**
 * A fake backend that keeps whether the sighting is a favorite, and records
 * the name of every request. `failFavorite` makes saving fail like an
 * unreachable server, and `latencyMs` delays the answers, so what the page
 * shows before the server has answered can be seen.
 */
function renderButton({
  favoritedByMe = false,
  failFavorite = false,
  latencyMs = 0,
  describedBy,
}: {
  favoritedByMe?: boolean
  failFavorite?: boolean
  latencyMs?: number
  describedBy?: string
} = {}) {
  const operations: string[] = []
  let saved = favoritedByMe
  const link = new ApolloLink((operation) => {
    operations.push(operation.operationName ?? 'unknown')
    if (operation.operationName === 'CreateAnonymousUser') {
      return of({
        data: {
          createAnonymousUser: {
            __typename: 'CreateAnonymousUserPayload',
            user: {
              __typename: 'User',
              id: '1',
              username: 'anonymous_new',
              email: null,
              createdAt: '2026-01-01T00:00:00.000Z',
            },
            key: 'new-key',
          },
        },
      }).pipe(delay(latencyMs))
    }
    if (operation.operationName === 'Sighting') {
      return of({
        data: { sighting: { ...sighting, favoritedByMe: saved } },
      }).pipe(delay(latencyMs))
    }
    if (failFavorite) return throwError(() => new Error('Offline'))
    saved = operation.operationName === 'FavoriteSighting'
    const field = saved ? 'favoriteSighting' : 'unfavoriteSighting'
    return of({
      data: {
        [field]: {
          __typename: 'Sighting',
          id: sighting.id,
          favoritedByMe: saved,
        },
      },
    }).pipe(delay(latencyMs))
  })
  render(
    <ApolloProvider client={new ApolloClient({ link, cache: createCache() })}>
      <Page describedBy={describedBy} />
    </ApolloProvider>,
  )
  return operations
}

beforeEach(() => {
  localStorageAuthStorage.setKey('existing-key')
})

describe('FavoriteButton', () => {
  it('is called Favorite and says with aria-pressed whether it is saved', async () => {
    renderButton()
    const button = await screen.findByRole('button', { name: 'Favorite' })
    expect(button).toHaveAttribute('aria-pressed', 'false')
  })

  it('is pressed for a sighting that is saved, and keeps its name', async () => {
    renderButton({ favoritedByMe: true })
    // The name does not change with the state, which aria-pressed carries.
    expect(
      await screen.findByRole('button', { name: 'Favorite', pressed: true }),
    ).toBeInTheDocument()
  })

  it('is described by the title of its sighting when it is in a list', async () => {
    renderButton({ describedBy: 'title' })
    expect(
      await screen.findByRole('button', { name: 'Favorite' }),
    ).toHaveAccessibleDescription('Seattle, USA')
  })

  it('changes before the server has answered, without asking for the sighting again', async () => {
    // The server takes half a second and the button gets 150 ms, so it can
    // only have changed because the cache was updated first.
    const operations = renderButton({ latencyMs: 500 })
    const button = await screen.findByRole('button', { name: 'Favorite' })

    fireEvent.click(button)

    await waitFor(
      () => expect(button).toHaveAttribute('aria-pressed', 'true'),
      { timeout: 150 },
    )
    expect(operations).toEqual(['Sighting', 'FavoriteSighting'])
    // After the answer it is still pressed, and nothing was fetched again.
    await new Promise((resolve) => setTimeout(resolve, 600))
    expect(button).toHaveAttribute('aria-pressed', 'true')
    expect(operations).toEqual(['Sighting', 'FavoriteSighting'])
  })

  it('removes a favorite with the next press, before the server has answered', async () => {
    const operations = renderButton({ favoritedByMe: true, latencyMs: 500 })
    const button = await screen.findByRole('button', { name: 'Favorite' })

    fireEvent.click(button)

    await waitFor(
      () => expect(button).toHaveAttribute('aria-pressed', 'false'),
      { timeout: 150 },
    )
    expect(operations).toContain('UnfavoriteSighting')
  })

  it('makes a user first when the browser has no key', async () => {
    localStorageAuthStorage.clear()
    const operations = renderButton()
    const button = await screen.findByRole('button', { name: 'Favorite' })

    fireEvent.click(button)

    await waitFor(() => expect(button).toHaveAttribute('aria-pressed', 'true'))
    expect(operations).toEqual([
      'Sighting',
      'CreateAnonymousUser',
      'FavoriteSighting',
    ])
    expect(localStorageAuthStorage.getKey()).toBe('new-key')
  })

  it('does not make another user when there is a key already', async () => {
    const operations = renderButton()
    fireEvent.click(await screen.findByRole('button', { name: 'Favorite' }))

    await waitFor(() => expect(operations).toContain('FavoriteSighting'))
    expect(operations).not.toContain('CreateAnonymousUser')
  })

  it('goes back and says so when the server could not save it', async () => {
    renderButton({ failFavorite: true })
    const button = await screen.findByRole('button', { name: 'Favorite' })

    fireEvent.click(button)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not save the favorite',
    )
    expect(button).toHaveAttribute('aria-pressed', 'false')
    expect(button).toHaveAccessibleDescription(/Could not save the favorite/)

    // Trying again clears the message.
    fireEvent.click(button)
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument())
  })

  it('ignores a second press while the first is on its way', async () => {
    const operations = renderButton({ latencyMs: 100 })
    const button = await screen.findByRole('button', { name: 'Favorite' })
    await waitFor(() => expect(operations).toEqual(['Sighting']))

    fireEvent.click(button)
    fireEvent.click(button)

    await new Promise((resolve) => setTimeout(resolve, 250))
    expect(
      operations.filter((name) => name.endsWith('avoriteSighting')),
    ).toEqual(['FavoriteSighting'])
    expect(button).toHaveAttribute('aria-pressed', 'true')
  })
})
