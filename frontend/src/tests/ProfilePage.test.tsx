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
import { createCache } from '../graphql/client'
import {
  FAVORITES_QUERY,
  PROFILE_PAGE_SIZE,
  PROFILE_QUERY,
} from '../graphql/queries'
import ProfilePage from '../pages/ProfilePage'
import { mockSightings, userSightingPage } from './mock-sightings'

const sightings = [mockSightings[3], mockSightings[2]].map((sighting) => ({
  ...sighting,
  __typename: 'Sighting',
  userSubmitted: true,
  ownedByMe: true,
}))
const me = {
  __typename: 'User',
  id: '41',
  createdAt: '2026-01-01T00:00:00.000Z',
  sightings: userSightingPage(sightings),
}
const firstPage = {
  query: PROFILE_QUERY,
  variables: { first: PROFILE_PAGE_SIZE },
}
const loaded = { request: firstPage, result: { data: { me } } }

const firstFavorites = {
  query: FAVORITES_QUERY,
  variables: { first: PROFILE_PAGE_SIZE },
}
const favoritesResult = (
  nodes: Parameters<typeof userSightingPage>[0],
  options?: Parameters<typeof userSightingPage>[1],
) => ({
  data: {
    me: {
      __typename: 'User',
      id: me.id,
      favorites: userSightingPage(nodes, options),
    },
  },
})

// A test that is not about favorites has none. A test that is supplies its
// own, which are used first.
function renderProfile(
  mocks: MockedProviderProps['mocks'],
  entry: { pathname: string; state?: unknown } = { pathname: '/profile' },
) {
  const noFavorites = {
    request: firstFavorites,
    result: favoritesResult([]),
    maxUsageCount: Infinity,
  }
  return render(
    <MockedProvider
      mocks={[...(mocks ?? []), noFavorites]}
      cache={createCache()}
    >
      <MemoryRouter initialEntries={[entry]}>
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
    fireEvent.click(
      within(
        screen.getByRole('dialog', { name: 'Delete this sighting?' }),
      ).getByRole('button', { name: 'Delete' }),
    )
    expect(
      (await screen.findByText('Your sighting was deleted.')).closest(
        '[role="status"]',
      ),
    ).not.toBeNull()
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

  it('says the sighting was updated when an edit sends the user here', async () => {
    renderProfile([loaded], {
      pathname: '/profile',
      state: { sightingUpdated: true },
    })
    const heading = screen.getByRole('heading', { level: 1, name: 'Profile' })
    const message = screen.getByText('Your sighting was updated.')
    expect(message.closest('[role="status"]')).not.toBeNull()
    // Focus moves to the heading, which the message describes, so screen
    // readers read both on arrival.
    expect(heading).toHaveFocus()
    expect(heading).toHaveAccessibleDescription('Your sighting was updated.')
    await screen.findByRole('link', { name: 'Trondheim, Norway' })
  })

  it('closes the message and moves focus to the heading', async () => {
    renderProfile([loaded], {
      pathname: '/profile',
      state: { sightingDeleted: true },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Close message' }))
    expect(
      screen.queryByText('Your sighting was deleted.'),
    ).not.toBeInTheDocument()
    const heading = screen.getByRole('heading', { level: 1, name: 'Profile' })
    expect(heading).toHaveFocus()
    expect(heading).not.toHaveAttribute('aria-describedby')
    await screen.findByRole('link', { name: 'Trondheim, Norway' })
  })

  it('shows no message when nothing was just changed', async () => {
    renderProfile([loaded])
    await screen.findByRole('link', { name: 'Trondheim, Norway' })
    expect(
      screen.queryByRole('button', { name: 'Close message' }),
    ).not.toBeInTheDocument()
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
              sightings: userSightingPage([
                { ...sightings[0], ownedByMe: false },
                sightings[1],
              ]),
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
    renderProfile([{ request: firstPage, result }])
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
      {
        ...loaded,
        result: { data: { me: { ...me, sightings: userSightingPage([]) } } },
      },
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
    // Each list loads on its own.
    expect(screen.getAllByText('Loading sightings…')).toHaveLength(2)
    expect(container.querySelector('[aria-live="polite"]')).toHaveTextContent(
      'Loading…',
    )
    expect(screen.queryByText(/You haven't submitted/)).not.toBeInTheDocument()
    await screen.findByRole('link', { name: 'Trondheim, Norway' })
  })

  describe('with more reports than fit on one page', () => {
    // A full page and 5 more, newest first. The ids count down to 101, so
    // the oldest report is always "City 101".
    const total = PROFILE_PAGE_SIZE + 5
    const reports = Array.from({ length: total }, (_, index) => ({
      ...sightings[0],
      id: String(100 + total - index),
      city: `City ${100 + total - index}`,
    }))
    const newest = `City ${100 + total}, Norway`
    const pageOne = {
      request: firstPage,
      result: {
        data: {
          me: {
            ...me,
            sightings: userSightingPage(reports.slice(0, PROFILE_PAGE_SIZE), {
              hasNextPage: true,
              totalCount: total,
            }),
          },
        },
      },
    }
    const pageTwoRequest = {
      query: PROFILE_QUERY,
      variables: {
        first: PROFILE_PAGE_SIZE,
        after: reports[PROFILE_PAGE_SIZE - 1].id,
      },
    }
    const pageTwo = {
      request: pageTwoRequest,
      result: {
        data: {
          me: {
            ...me,
            sightings: userSightingPage(reports.slice(PROFILE_PAGE_SIZE), {
              totalCount: total,
            }),
          },
        },
      },
    }
    const shownIds = () =>
      screen
        .getAllByRole('heading', { level: 3 })
        .map((heading) =>
          within(heading).getByRole('link').getAttribute('href'),
        )

    it('shows the first page and loads the rest without repeating or skipping any', async () => {
      renderProfile([pageOne, pageTwo])
      await screen.findByRole('link', { name: newest })
      expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(
        PROFILE_PAGE_SIZE,
      )
      expect(
        screen.getByText(`Showing ${PROFILE_PAGE_SIZE} of ${total} results`),
      ).toBeInTheDocument()

      fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
      await screen.findByRole('link', { name: 'City 101, Norway' })
      expect(shownIds()).toEqual(
        reports.map((report) => `/sightings/${report.id}`),
      )
      expect(screen.getByText(`${total} results`)).toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: 'Load more' }),
      ).not.toBeInTheDocument()
    })

    it('keeps the loaded reports and offers a retry when loading more fails', async () => {
      renderProfile([
        pageOne,
        { request: pageTwoRequest, error: new Error('Offline') },
        pageTwo,
      ])
      await screen.findByRole('link', { name: newest })

      fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Could not load more sightings.',
      )
      expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(
        PROFILE_PAGE_SIZE,
      )

      fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
      await screen.findByRole('link', { name: 'City 101, Norway' })
      expect(shownIds()).toHaveLength(total)
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    })

    it('shows that the next page is loading', async () => {
      renderProfile([pageOne, { ...pageTwo, delay: 50 }])
      await screen.findByRole('link', { name: newest })
      fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
      expect(
        await screen.findByRole('button', { name: 'Loading…' }),
      ).toHaveAttribute('aria-disabled', 'true')
      await screen.findByRole('link', { name: 'City 101, Norway' })
    })
  })

  it('announces errors and recovers when the user retries', async () => {
    renderProfile([{ request: firstPage, error: new Error('Offline') }, loaded])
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
  // The list is on the page from the start, so tests wait for what is in it.
  const loadedFavorites = () =>
    within(section()).findAllByRole('button', { name: 'Unfavorite' })

  describe('favorites', () => {
    // Saved most recently first, as the server sends them.
    const favorites = [mockSightings[5], mockSightings[6]].map((sighting) => ({
      ...sighting,
      __typename: 'Sighting',
      favoritedByMe: true,
    }))
    const withFavorites = {
      request: firstFavorites,
      result: favoritesResult(favorites),
    }

    it('lists the favorites under their own heading, with Unfavorite on each', async () => {
      renderProfile([loaded, withFavorites])

      await loadedFavorites()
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
        loaded,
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
      const [first] = await loadedFavorites()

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
        loaded,
        withFavorites,
        {
          request: {
            query: UNFAVORITE_SIGHTING_MUTATION,
            variables: { id: '6' },
          },
          error: new Error('Network down'),
        },
      ])
      const [first] = await loadedFavorites()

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

  describe('favorites with more than fit on one page', () => {
    // A full page and 5 more, the most recently saved first.
    const total = PROFILE_PAGE_SIZE + 5
    const saved = Array.from({ length: total }, (_, index) => ({
      ...mockSightings[5],
      __typename: 'Sighting',
      favoritedByMe: true,
      id: String(200 + total - index),
      city: `Saved ${200 + total - index}`,
    }))
    const pageOne = {
      request: firstFavorites,
      result: favoritesResult(saved.slice(0, PROFILE_PAGE_SIZE), {
        hasNextPage: true,
        totalCount: total,
      }),
    }
    const pageTwoRequest = {
      query: FAVORITES_QUERY,
      variables: {
        first: PROFILE_PAGE_SIZE,
        after: saved[PROFILE_PAGE_SIZE - 1].id,
      },
    }
    const pageTwo = {
      request: pageTwoRequest,
      result: favoritesResult(saved.slice(PROFILE_PAGE_SIZE), {
        totalCount: total,
      }),
    }
    const shownIds = () =>
      within(section())
        .getAllByRole('heading', { level: 3 })
        .map((heading) =>
          within(heading).getByRole('link').getAttribute('href'),
        )

    it('loads the rest without repeating or skipping any', async () => {
      renderProfile([loaded, pageOne, pageTwo])
      await loadedFavorites()
      expect(shownIds()).toHaveLength(PROFILE_PAGE_SIZE)
      expect(
        within(section()).getByText(
          `Showing ${PROFILE_PAGE_SIZE} of ${total} results`,
        ),
      ).toBeInTheDocument()

      fireEvent.click(
        within(section()).getByRole('button', { name: 'Load more' }),
      )
      await waitFor(() => expect(shownIds()).toHaveLength(total))
      expect(shownIds()).toEqual(saved.map((item) => `/sightings/${item.id}`))
      expect(
        within(section()).queryByRole('button', { name: 'Load more' }),
      ).not.toBeInTheDocument()
    })

    it('keeps the loaded favorites and offers a retry when loading more fails', async () => {
      renderProfile([
        loaded,
        pageOne,
        { request: pageTwoRequest, error: new Error('Offline') },
        pageTwo,
      ])
      await loadedFavorites()

      fireEvent.click(
        within(section()).getByRole('button', { name: 'Load more' }),
      )
      expect(await within(section()).findByRole('alert')).toHaveTextContent(
        'Could not load more sightings.',
      )
      expect(shownIds()).toHaveLength(PROFILE_PAGE_SIZE)

      fireEvent.click(
        within(section()).getByRole('button', { name: 'Try again' }),
      )
      await waitFor(() => expect(shownIds()).toHaveLength(total))
    })

    it('counts down when a favorite is removed, and still loads the next page', async () => {
      renderProfile([
        loaded,
        pageOne,
        {
          request: {
            query: UNFAVORITE_SIGHTING_MUTATION,
            variables: { id: saved[PROFILE_PAGE_SIZE - 1].id },
          },
          result: {
            data: {
              unfavoriteSighting: {
                __typename: 'Sighting',
                id: saved[PROFILE_PAGE_SIZE - 1].id,
                favoritedByMe: false,
              },
            },
          },
        },
        pageTwo,
      ])
      const buttons = await loadedFavorites()

      // The last one of the page, which is where the next page starts.
      fireEvent.click(buttons[PROFILE_PAGE_SIZE - 1])
      await waitFor(() =>
        expect(shownIds()).toHaveLength(PROFILE_PAGE_SIZE - 1),
      )
      expect(
        within(section()).getByText(
          `Showing ${PROFILE_PAGE_SIZE - 1} of ${total - 1} results`,
        ),
      ).toBeInTheDocument()

      fireEvent.click(
        within(section()).getByRole('button', { name: 'Load more' }),
      )
      await waitFor(() => expect(shownIds()).toHaveLength(total - 1))
    })
  })

  describe('map credit', () => {
    const credit = { name: 'OpenStreetMap contributors' }

    it('is shown once for both lists, under the favorites', async () => {
      renderProfile([
        loaded,
        {
          request: firstFavorites,
          result: favoritesResult(
            [mockSightings[5]].map((sighting) => ({
              ...sighting,
              __typename: 'Sighting',
              favoritedByMe: true,
            })),
          ),
        },
      ])
      await loadedFavorites()

      const links = screen.getAllByRole('link', credit)
      expect(links).toHaveLength(1)
      expect(
        section().compareDocumentPosition(links[0]) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy()
    })

    it('is still shown when only submitted sightings have pictures', async () => {
      renderProfile([loaded])
      await screen.findByRole('link', { name: 'Trondheim, Norway' })

      expect(screen.getAllByRole('link', credit)).toHaveLength(1)
    })
  })
})
