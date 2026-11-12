import {
  MockedProvider,
  type MockedProviderProps,
} from '@apollo/client/testing/react'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DELETE_SIGHTING_MUTATION } from '../graphql/mutations'
import { localStorageAuthStorage } from '../graphql/auth-link'
import { UNFAVORITE_SIGHTING_MUTATION } from '../graphql/mutations'
import { PROFILE_QUERY } from '../graphql/queries'
import ProfilePage from '../pages/ProfilePage'
import { mockSightings } from './mock-sightings'

const sightings = [mockSightings[3], mockSightings[2]].map((sighting) => ({
  ...sighting,
  __typename: 'Sighting',
  userSubmitted: true,
  ownedByMe: true,
}))
const me = {
  __typename: 'User',
  id: '41',
  username: 'anonymous_profile',
  email: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  sightings,
  favorites: [],
}
const loaded = { request: { query: PROFILE_QUERY }, result: { data: { me } } }

function renderProfile(mocks: MockedProviderProps['mocks']) {
  return render(
    <MockedProvider mocks={mocks}>
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>
    </MockedProvider>,
  )
}

beforeEach(() => {
  localStorageAuthStorage.setKey('profile-test-key')
})
afterEach(() => vi.restoreAllMocks())

describe('ProfilePage', () => {
  it('removes a confirmed report while preserving the other report and restoring focus', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderProfile([
      loaded,
      {
        request: {
          query: DELETE_SIGHTING_MUTATION,
          variables: { id: sightings[0].id },
        },
        result: { data: { deleteSighting: sightings[0].id } },
      },
    ])
    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Delete sighting in Trondheim, Norway',
      }),
    )
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Your sighting was deleted.',
    )
    expect(
      screen.queryByRole('link', { name: /^Trondheim, Norway$/ }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: /^Oslo, Norway$/ }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { level: 1, name: 'Profile' }),
    ).toHaveFocus()
  })

  it('lists the submitted sightings in server order with detail links and semantic headings', async () => {
    renderProfile([loaded])
    expect(
      await screen.findByRole('link', { name: 'Trondheim, Norway' }),
    ).toHaveAttribute('href', '/sightings/4')
    const links = screen
      .getAllByRole('heading', { level: 3 })
      .map((heading) => within(heading).getByRole('link'))
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/sightings/4',
      '/sightings/3',
    ])
    expect(
      screen.getByRole('heading', { level: 1, name: 'Profile' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { level: 2, name: 'Your sightings' }),
    ).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(2)
    expect(
      screen.getByText(
        /This profile belongs to this browser.*Clearing site data/,
      ),
    ).toBeInTheDocument()
    expect(document.title).toBe('Profile · UFOund it')
    expect(
      screen.getByRole('link', { name: 'Edit sighting in Trondheim, Norway' }),
    ).toHaveAttribute('href', '/sightings/4/edit')
  })

  it('only offers edit actions on owned reports', async () => {
    renderProfile([
      {
        ...loaded,
        result: {
          data: {
            me: {
              ...me,
              sightings: [{ ...sightings[0], ownedByMe: false }, sightings[1]],
            },
          },
        },
      },
    ])
    await screen.findByRole('link', { name: 'Trondheim, Norway' })
    expect(
      screen.queryByRole('link', {
        name: 'Edit sighting in Trondheim, Norway',
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Edit sighting in Oslo, Norway' }),
    ).toHaveAttribute('href', '/sightings/3/edit')
  })

  it('shows the empty state without sending a query or creating a user when no key exists', () => {
    localStorageAuthStorage.clear()
    const result = vi.fn(() => ({ data: { me } }))
    renderProfile([{ request: { query: PROFILE_QUERY }, result }])
    expect(
      screen.getByText(/You haven't submitted any sightings/),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Report a sighting' }),
    ).toHaveAttribute('href', '/submit')
    expect(result).not.toHaveBeenCalled()
    expect(localStorageAuthStorage.getKey()).toBeNull()
  })

  it('offers reporting when the current user has no sightings', async () => {
    renderProfile([
      { ...loaded, result: { data: { me: { ...me, sightings: [] } } } },
    ])
    expect(
      await screen.findByRole('link', { name: 'Report a sighting' }),
    ).toHaveAttribute('href', '/submit')
    expect(screen.queryByRole('list')).not.toBeInTheDocument()
  })

  it('handles an unknown browser key without creating another user', async () => {
    renderProfile([{ ...loaded, result: { data: { me: null } } }])
    expect(
      await screen.findByRole('link', { name: 'Report a sighting' }),
    ).toBeInTheDocument()
    expect(localStorageAuthStorage.getKey()).toBe('profile-test-key')
  })

  it('announces loading before the sightings arrive', async () => {
    const { container } = renderProfile([{ ...loaded, delay: 50 }])
    expect(screen.getByText('Loading sightings…')).toBeInTheDocument()
    expect(container.querySelector('[aria-live="polite"]')).toHaveTextContent(
      'Loading…',
    )
    expect(screen.queryByText(/You haven't submitted/)).not.toBeInTheDocument()
    await screen.findByRole('link', { name: 'Trondheim, Norway' })
  })

  it('announces errors and recovers when the user retries', async () => {
    renderProfile([
      { request: { query: PROFILE_QUERY }, error: new Error('Offline') },
      loaded,
    ])
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load sightings.',
    )
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(
      await screen.findByRole('link', { name: 'Trondheim, Norway' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  const section = () => screen.getByRole('region', { name: 'Favorites' })

  describe('favorites', () => {
    // Saved most recently first, as the server sends them.
    const favorites = [mockSightings[5], mockSightings[6]].map((sighting) => ({
      ...sighting,
      __typename: 'Sighting',
      favoritedByMe: true,
    }))
    const withFavorites = {
      ...loaded,
      result: { data: { me: { ...me, favorites } } },
    }

    it('lists the favorites under their own heading, with Unfavorite on each', async () => {
      renderProfile([withFavorites])

      expect(
        await screen.findByRole('heading', { level: 2, name: 'Favorites' }),
      ).toBeInTheDocument()
      const links = within(section())
        .getAllByRole('heading', { level: 3 })
        .map((heading) => within(heading).getByRole('link'))
      expect(links.map((link) => link.getAttribute('href'))).toEqual([
        '/sightings/6',
        '/sightings/7',
      ])
      const buttons = within(section()).getAllByRole('button', {
        name: 'Unfavorite',
      })
      expect(buttons).toHaveLength(2)
      // Which sighting it is, after the name.
      expect(buttons[0]).toHaveAccessibleDescription(links[0].textContent!)
      // The two lists have a heading each, with different ids.
      const ids = [...document.querySelectorAll('[id]')].map((el) => el.id)
      expect(new Set(ids).size).toBe(ids.length)
    })

    it('says how to get one when there are none', async () => {
      renderProfile([loaded])

      expect(
        await within(
          await screen.findByRole('region', { name: 'Favorites' }),
        ).findByText(/You haven't saved any favorites yet/),
      ).toBeInTheDocument()
      expect(
        within(section()).getByRole('link', { name: 'Browse sightings' }),
      ).toHaveAttribute('href', '/')
    })

    it('removes a favorite at once and moves focus to the heading', async () => {
      renderProfile([
        withFavorites,
        {
          request: {
            query: UNFAVORITE_SIGHTING_MUTATION,
            variables: { id: '6' },
          },
          delay: 300,
          result: {
            data: {
              unfavoriteSighting: {
                __typename: 'Sighting',
                id: '6',
                favoritedByMe: false,
              },
            },
          },
        },
      ])
      await screen.findByRole('heading', { level: 2, name: 'Favorites' })
      const [first] = within(section()).getAllByRole('button', {
        name: 'Unfavorite',
      })

      fireEvent.click(first)

      // Before the server has answered, the first one is gone and the
      // second is left.
      await waitFor(
        () =>
          expect(
            within(section())
              .getAllByRole('heading', { level: 3 })
              .map((heading) =>
                within(heading).getByRole('link').getAttribute('href'),
              ),
          ).toEqual(['/sightings/7']),
        { timeout: 150 },
      )
      // The button that was pressed has left, so focus is on the heading.
      expect(
        screen.getByRole('heading', { level: 2, name: 'Favorites' }),
      ).toHaveFocus()
    })

    it('says so when a favorite could not be removed, as it returns to the list', async () => {
      renderProfile([
        withFavorites,
        {
          request: {
            query: UNFAVORITE_SIGHTING_MUTATION,
            variables: { id: '6' },
          },
          error: new Error('Network down'),
        },
      ])
      await screen.findByRole('heading', { level: 2, name: 'Favorites' })
      const [first] = within(section()).getAllByRole('button', {
        name: 'Unfavorite',
      })

      fireEvent.click(first)

      expect(await screen.findByRole('alert')).toHaveTextContent(
        /Could not remove the favorite in .*It is back in the list/,
      )
      // Apollo put the old state back.
      expect(
        within(section()).getAllByRole('heading', { level: 3 }),
      ).toHaveLength(2)
    })
  })

  describe('map credit', () => {
    const credit = { name: 'OpenStreetMap contributors' }

    it('is shown once for both lists, under the favorites', async () => {
      renderProfile([
        {
          ...loaded,
          result: {
            data: {
              me: {
                ...me,
                favorites: [mockSightings[5]].map((sighting) => ({
                  ...sighting,
                  __typename: 'Sighting',
                  favoritedByMe: true,
                })),
              },
            },
          },
        },
      ])
      await screen.findByRole('heading', { level: 2, name: 'Favorites' })

      const links = screen.getAllByRole('link', credit)
      expect(links).toHaveLength(1)
      expect(
        section().compareDocumentPosition(links[0]) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    })

    it('is still shown when only submitted sightings have pictures', async () => {
      renderProfile([loaded])
      await screen.findByRole('region', { name: 'Favorites' })

      expect(screen.getAllByRole('link', credit)).toHaveLength(1)
    })
  })
})
