import {
  MockedProvider,
  type MockedProviderProps,
} from '@apollo/client/testing/react'
import { GraphQLError } from 'graphql'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SIGHTING_QUERY } from '../graphql/queries'
import SightingDetailPage from '../pages/SightingDetailPage'
import { mockSightings } from './mock-sightings'

vi.mock('../components/SightingMap', () => ({
  default: ({
    interactive,
    zoom,
  }: {
    interactive?: boolean
    zoom?: number
  }) => (
    <div
      data-testid="detail-map"
      data-interactive={interactive}
      data-zoom={zoom}
    />
  ),
}))

const found = {
  request: { query: SIGHTING_QUERY, variables: { id: '1' } },
  result: {
    data: { sighting: { __typename: 'Sighting', ...mockSightings[0] } },
  },
}

function renderDetailPage(
  path: string,
  mocks: MockedProviderProps['mocks'],
  state?: unknown,
) {
  return render(
    <MockedProvider mocks={mocks}>
      <MemoryRouter initialEntries={[{ pathname: path, state }]}>
        <Routes>
          <Route path="/sightings/:id" element={<SightingDetailPage />} />
        </Routes>
      </MemoryRouter>
    </MockedProvider>,
  )
}

describe('SightingDetailPage', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  for (const favoritedByMe of [false, true]) {
    it(`has a Favorite button that is pressed only for a favorite (favoritedByMe=${favoritedByMe})`, async () => {
      renderDetailPage('/sightings/1', [
        {
          ...found,
          result: {
            data: {
              sighting: { ...found.result.data.sighting, favoritedByMe },
            },
          },
        },
      ])

      // Called just Favorite, since the page is about one sighting, and the
      // state is in aria-pressed.
      expect(
        await screen.findByRole('button', {
          name: 'Favorite',
          pressed: favoritedByMe,
        }),
      ).toBeInTheDocument()
    })
  }

  for (const ownedByMe of [true, false]) {
    it(`shows an edit action only for owned reports (ownedByMe=${ownedByMe})`, async () => {
      vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
      renderDetailPage('/sightings/1', [
        {
          ...found,
          result: {
            data: { sighting: { ...found.result.data.sighting, ownedByMe } },
          },
        },
      ])
      await screen.findByRole('heading', {
        name: 'San Marcos, TX, United States',
      })
      const edit = screen.queryByRole('link', { name: 'Edit sighting' })
      if (ownedByMe) expect(edit).toHaveAttribute('href', '/sightings/1/edit')
      else expect(edit).not.toBeInTheDocument()
      const deleteButton = screen.queryByRole('button', {
        name: /^Delete sighting in/,
      })
      if (ownedByMe) expect(deleteButton).toBeInTheDocument()
      else expect(deleteButton).not.toBeInTheDocument()
    })
  }

  it('says the sighting was added when the report form opens it (#304)', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    renderDetailPage('/sightings/1', [found], { sightingAdded: true })

    const message = screen.getByText('Your sighting was added.')
    expect(message.closest('[role="status"]')).not.toBeNull()
    // Focus moves to the heading once the sighting is shown, and the
    // message describes it, so screen readers read both.
    const heading = await screen.findByRole('heading', {
      level: 1,
      name: /San Marcos/,
    })
    await waitFor(() => expect(heading).toHaveFocus())
    expect(heading).toHaveAccessibleDescription('Your sighting was added.')
  })

  it('closes the message and moves focus to the heading', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    renderDetailPage('/sightings/1', [found], { sightingAdded: true })
    const heading = await screen.findByRole('heading', {
      level: 1,
      name: /San Marcos/,
    })

    fireEvent.click(screen.getByRole('button', { name: 'Close message' }))

    expect(
      screen.queryByText('Your sighting was added.'),
    ).not.toBeInTheDocument()
    expect(heading).toHaveFocus()
    expect(heading).not.toHaveAttribute('aria-describedby')
  })

  it('keeps the search to go back to when it forgets the message', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    renderDetailPage('/sightings/1', [found], {
      sightingAdded: true,
      fromSearch: '?q=San+Marcos',
    })
    await screen.findByRole('heading', { level: 1, name: /San Marcos/ })

    expect(
      screen.getByRole('link', { name: 'Back to results' }),
    ).toHaveAttribute('href', '/?q=San+Marcos')
  })

  it('shows no message when opened any other way', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    renderDetailPage('/sightings/1', [found])
    await screen.findByRole('heading', { level: 1, name: /San Marcos/ })

    expect(
      screen.queryByRole('button', { name: 'Close message' }),
    ).not.toBeInTheDocument()
  })

  it('renders sighting details and preserves the originating search link', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const { container } = renderDetailPage('/sightings/1', [found], {
      fromSearch:
        '?q=San+Marcos&sort=city-asc&shape=disk&country=us&from=1990-01-01&to=2020-12-31',
    })
    const announcement = container.querySelector('[aria-live="polite"]')
    const content = screen.getByRole('article')

    expect(announcement).toHaveTextContent('Loading sighting…')
    expect(announcement).toHaveAttribute('aria-atomic', 'true')
    expect(content).toHaveAttribute('aria-busy', 'true')
    expect(content).not.toContainElement(announcement as HTMLElement)

    expect(
      screen.getByRole('heading', { name: 'Loading sighting…' }),
    ).toBeInTheDocument()
    expect(
      await screen.findByRole('heading', {
        name: 'San Marcos, TX, United States',
      }),
    ).toBeInTheDocument()
    expect(container.querySelectorAll('[aria-live]')).toHaveLength(1)
    expect(container.querySelector('[aria-live]')).toBe(announcement)
    expect(announcement).toHaveTextContent('San Marcos, TX, United States')
    expect(screen.getByRole('article')).toBe(content)
    expect(content).toHaveAttribute('aria-busy', 'false')
    expect(screen.getByText('45 min')).toBeInTheDocument()
    expect(screen.getByText(/This event took place/)).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Back to results' }),
    ).toHaveAttribute(
      'href',
      '/?q=San+Marcos&sort=city-asc&shape=disk&country=us&from=1990-01-01&to=2020-12-31',
    )
    expect(screen.getByTestId('detail-map')).toHaveAttribute(
      'data-interactive',
      'true',
    )
    expect(screen.getByTestId('detail-map')).toHaveAttribute('data-zoom', '11')
    expect(document.title).toBe('San Marcos, TX, United States · UFOund it')
  })

  it('shows fallbacks for a missing shape and hides missing comments', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const sighting = {
      ...found.result.data.sighting,
      shape: null,
      comments: null,
    }
    renderDetailPage('/sightings/1', [
      { ...found, result: { data: { sighting } } },
    ])

    expect(
      await screen.findByRole('heading', {
        name: 'San Marcos, TX, United States',
      }),
    ).toBeInTheDocument()
    expect(screen.getByText('Unknown')).toBeInTheDocument()
    expect(screen.queryByText(/This event took place/)).not.toBeInTheDocument()
  })

  it('shows when the sighting was reported and its coordinates', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    // With a time, so the date is read as local time in every timezone.
    const sighting = {
      ...found.result.data.sighting,
      datePosted: '2004-04-27T10:00:00',
    }
    renderDetailPage('/sightings/1', [
      { ...found, result: { data: { sighting } } },
    ])

    expect(await screen.findByText('Reported on')).toBeInTheDocument()
    expect(screen.getByText('Apr 27, 2004')).toHaveAttribute(
      'dateTime',
      '2004-04-27T10:00:00',
    )
    expect(screen.getByText('29.8831° N, 97.9411° W')).toBeInTheDocument()
  })

  it('shows Unknown for a missing report date and coordinates', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const sighting = {
      ...found.result.data.sighting,
      datePosted: null,
      latitude: null,
      longitude: null,
    }
    renderDetailPage('/sightings/1', [
      { ...found, result: { data: { sighting } } },
    ])

    expect(await screen.findByText('Reported on')).toBeInTheDocument()
    // One for the report date and one for the coordinates.
    expect(screen.getAllByText('Unknown')).toHaveLength(2)
  })

  it('marks a sighting submitted by a user', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const sighting = { ...found.result.data.sighting, userSubmitted: true }
    renderDetailPage('/sightings/1', [
      { ...found, result: { data: { sighting } } },
    ])

    expect(await screen.findByText('User submitted')).toBeInTheDocument()
    // Outside the heading, so the page title is still just the location.
    expect(
      screen.getByRole('heading', { name: 'San Marcos, TX, United States' }),
    ).toBeInTheDocument()
  })

  it('does not mark sightings from the dataset', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    renderDetailPage('/sightings/1', [found])

    expect(
      await screen.findByRole('heading', {
        name: 'San Marcos, TX, United States',
      }),
    ).toBeInTheDocument()
    expect(screen.queryByText('User submitted')).not.toBeInTheDocument()
    expect(screen.queryByText('Location uncertain')).not.toBeInTheDocument()
    expect(screen.queryByText(/may be wrong/)).not.toBeInTheDocument()
  })

  it('says when the place name and the country disagree', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const sighting = {
      ...found.result.data.sighting,
      city: 'demming (canada)',
      state: null,
      country: 'us',
      locationUncertain: true,
    }
    renderDetailPage('/sightings/1', [
      { ...found, result: { data: { sighting } } },
    ])

    expect(await screen.findByText('Location uncertain')).toBeInTheDocument()
    expect(
      screen.getByText(
        'The place name and the country disagree, so the country and the position on the map may be wrong.',
      ),
    ).toBeInTheDocument()
    // Outside the heading, so the page title is still just the location.
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'demming (canada), United States',
      }),
    ).toBeInTheDocument()
  })

  it('does not suggest a retry when the server fails', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    renderDetailPage('/sightings/1', [
      { ...found, result: { errors: [new GraphQLError('Database down')] } },
    ])

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The server could not load this sighting',
    )
    expect(
      screen.queryByRole('button', { name: 'Try again' }),
    ).not.toBeInTheDocument()
  })

  it('handles unknown ids and links back to the unfiltered list', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    renderDetailPage('/sightings/missing', [
      {
        request: { query: SIGHTING_QUERY, variables: { id: 'missing' } },
        result: { data: { sighting: null } },
      },
    ])

    expect(
      await screen.findByRole('heading', { name: 'Sighting not found' }),
    ).toBeInTheDocument()
    expect(
      screen.getByText('There is no sighting with id “missing”.'),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Back to results' }),
    ).toHaveAttribute('href', '/')
    expect(screen.queryByTestId('detail-map')).not.toBeInTheDocument()
    expect(document.title).toBe('Sighting not found · UFOund it')
    expect(screen.getByRole('article')).toHaveAttribute('aria-busy', 'false')
    expect(document.querySelector('[aria-live]')).toHaveTextContent(
      'Sighting not found',
    )
  })

  it('shows an error and lets the user retry', async () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    const { container } = renderDetailPage('/sightings/1', [
      { ...found, error: new Error('Network down') },
      found,
    ])
    const announcement = container.querySelector('[aria-live]')

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Check your connection',
    )
    expect(
      screen.getByRole('heading', { name: 'Could not load sighting' }),
    ).toBeInTheDocument()

    expect(announcement).toBeEmptyDOMElement()
    expect(screen.getByRole('article')).toHaveAttribute('aria-busy', 'false')
    const retryButton = screen.getByRole('button', { name: 'Try again' })
    expect(retryButton).toHaveClass('sighting-results__button')
    fireEvent.click(retryButton)

    await waitFor(() =>
      expect(announcement).toHaveTextContent('Loading sighting…'),
    )
    expect(screen.getByRole('article')).toHaveAttribute('aria-busy', 'true')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()

    expect(
      await screen.findByRole('heading', {
        name: 'San Marcos, TX, United States',
      }),
    ).toBeInTheDocument()
    expect(container.querySelectorAll('[aria-live]')).toHaveLength(1)
    expect(container.querySelector('[aria-live]')).toBe(announcement)
    expect(announcement).toHaveTextContent('San Marcos, TX, United States')
    expect(screen.getByRole('article')).toHaveAttribute('aria-busy', 'false')
  })
})
