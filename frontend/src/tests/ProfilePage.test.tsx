import {
  MockedProvider,
  type MockedProviderProps,
} from '@apollo/client/testing/react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DELETE_SIGHTING_MUTATION } from '../graphql/mutations'
import { localStorageAuthStorage } from '../graphql/auth-link'
import { createCache } from '../graphql/client'
import { PROFILE_PAGE_SIZE, PROFILE_QUERY } from '../graphql/queries'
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
  username: 'anonymous_profile',
  email: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  sightings: userSightingPage(sightings),
}
const firstPage = {
  query: PROFILE_QUERY,
  variables: { first: PROFILE_PAGE_SIZE },
}
const loaded = { request: firstPage, result: { data: { me } } }

function renderProfile(mocks: MockedProviderProps['mocks']) {
  return render(
    <MockedProvider mocks={mocks} cache={createCache()}>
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
    expect(screen.getByText('Loading sightings…')).toBeInTheDocument()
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
})
