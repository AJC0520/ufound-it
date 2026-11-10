import { fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SightingList from '../components/SightingList'
import { formatLocation } from '../utils/format-sighting'
import { mockSightings } from './mock-sightings'

type Props = ComponentProps<typeof SightingList>

// Defaults to loaded results, so each test only states what it changes.
function renderList(props: Partial<Props> = {}) {
  const sightings = props.sightings ?? [mockSightings[0]]
  const onRetry = vi.fn()
  const onLoadMore = vi.fn()
  const list = (nextProps: Partial<Props>) => (
    <MemoryRouter initialEntries={['/?q=Texas']}>
      <SightingList
        sightings={sightings}
        totalCount={sightings.length}
        loading={false}
        error={false}
        onRetry={onRetry}
        hasNextPage={false}
        loadingMore={false}
        loadMoreFailed={false}
        onLoadMore={onLoadMore}
        {...nextProps}
      />
    </MemoryRouter>
  )
  const { rerender } = render(list(props))
  // Re-renders with changed props, like the parent does when a page loads.
  const update = (nextProps: Partial<Props>) =>
    rerender(list({ ...props, ...nextProps }))
  return { onRetry, onLoadMore, update }
}

describe('SightingList', () => {
  it('renders sightings, formatted fields, and detail links', () => {
    renderList()

    expect(screen.getByText('1 result')).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'San Marcos, TX, United States' }),
    ).toHaveAttribute('href', '/sightings/1')
    expect(screen.getByText('cylinder')).toBeInTheDocument()
    expect(screen.getByText('45 min')).toBeInTheDocument()
    expect(
      screen.getByText(/occurred after a Boy Scout meeting/),
    ).toBeInTheDocument()
    // A picture of the place, not an interactive map.
    expect(
      document.querySelector<HTMLImageElement>('.map-thumbnail__tile')?.src,
    ).toMatch(/^https:\/\/tile\.openstreetmap\.org\/5\//)
  })

  it('labels when each sighting happened and when it was reported', () => {
    renderList({
      sightings: [
        {
          ...mockSightings[0],
          datetime: '1999-10-10T20:30:00',
          datePosted: '2004-04-27T00:00:00',
        },
      ],
    })

    const value = (label: string) =>
      screen.getByText(label, { selector: 'dt' }).nextElementSibling
    expect(value('Sighted')).toHaveTextContent('Oct 10, 1999')
    expect(value('Sighted')?.querySelector('time')).toHaveAttribute(
      'dateTime',
      '1999-10-10T20:30:00',
    )
    expect(value('Reported on')).toHaveTextContent('Apr 27, 2004')
    expect(value('Reported on')?.querySelector('time')).toHaveAttribute(
      'dateTime',
      '2004-04-27T00:00:00',
    )
  })

  it('marks only the sightings whose place name and country disagree', () => {
    renderList({
      sightings: [
        {
          ...mockSightings[0],
          city: 'demming (canada)',
          state: null,
          locationUncertain: true,
        },
        mockSightings[1],
      ],
    })

    expect(screen.getAllByText('Location uncertain')).toHaveLength(1)
    const link = screen.getByRole('link', {
      name: 'demming (canada), United States',
    })
    expect(link.closest('li')).toHaveTextContent('Location uncertain')
  })

  it('marks only the sightings submitted by users', () => {
    renderList({
      sightings: [
        { ...mockSightings[0], userSubmitted: true },
        mockSightings[1],
      ],
    })

    expect(screen.getAllByText('User submitted')).toHaveLength(1)
    // The badge is not part of the link, so its name stays the location.
    const link = screen.getByRole('link', {
      name: 'San Marcos, TX, United States',
    })
    expect(link.closest('li')).toHaveTextContent('User submitted')
  })

  it('shows how many of the total matches are loaded', () => {
    renderList({ totalCount: 80328 })

    expect(screen.getByText('Showing 1 of 80,328 results')).toBeInTheDocument()
  })

  it('says there are more when the server stopped counting', () => {
    renderList({ totalCount: 10000, totalCountCapped: true })

    expect(screen.getByText('Showing 1 of 10,000+ results')).toBeInTheDocument()
  })

  it('shows a load more button only when there is another page', () => {
    const { onLoadMore } = renderList({ hasNextPage: true, totalCount: 40 })

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }))
    expect(onLoadMore).toHaveBeenCalledOnce()
  })

  it('hides the load more button on the last page', () => {
    renderList({ hasNextPage: false })

    expect(
      screen.queryByRole('button', { name: 'Load more' }),
    ).not.toBeInTheDocument()
  })

  it('keeps the button focusable but marked busy while the next page loads', () => {
    renderList({ hasNextPage: true, loadingMore: true, totalCount: 40 })

    const button = screen.getByRole('button', { name: 'Loading…' })
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(button).not.toBeDisabled()
    expect(screen.getByRole('list')).not.toHaveAttribute('aria-busy', 'true')
  })

  it('moves focus to the first new result when the last page loads', () => {
    const { update } = renderList({
      sightings: [mockSightings[0]],
      hasNextPage: true,
      totalCount: 2,
    })

    const button = screen.getByRole('button', { name: 'Load more' })
    button.focus()
    fireEvent.click(button)
    update({ loadingMore: true })
    // The last page removes the button, which held focus.
    update({ sightings: mockSightings.slice(0, 2), hasNextPage: false })

    expect(
      screen.getByRole('link', { name: formatLocation(mockSightings[1]) }),
    ).toHaveFocus()
  })

  it('offers to try again when the next page fails', () => {
    renderList({ hasNextPage: true, loadMoreFailed: true, totalCount: 40 })

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not load more sightings',
    )
    expect(
      screen.getByRole('button', { name: 'Try again' }),
    ).toBeInTheDocument()
  })

  it('shows fallbacks for fields the API returns as null', () => {
    renderList({
      sightings: [
        {
          ...mockSightings[0],
          datetime: null,
          city: null,
          state: null,
          country: null,
          shape: null,
          durationSeconds: null,
          comments: null,
          datePosted: null,
        },
      ],
    })

    expect(
      screen.getByRole('link', { name: 'Unknown location' }),
    ).toBeInTheDocument()
    // Sighted, reported on, shape and duration.
    expect(screen.getAllByText('Unknown')).toHaveLength(4)
    expect(document.querySelector('time')).toBeNull()
  })

  it('uses plural result text and explains when no sightings match', () => {
    renderList({ sightings: [] })

    expect(screen.getByText('0 results')).toBeInTheDocument()
    expect(
      screen.getByText(/No sightings match your search/),
    ).toBeInTheDocument()
  })

  it('shows a loading message before the first results arrive', () => {
    renderList({ sightings: [], loading: true })

    expect(screen.getByText('Loading…')).toBeInTheDocument()
    expect(screen.getByText('Loading sightings…')).toBeInTheDocument()
    expect(
      screen.queryByText(/No sightings match your search/),
    ).not.toBeInTheDocument()
  })

  it('keeps the previous results visible but busy while a new search loads', () => {
    renderList({ loading: true })

    expect(screen.getByRole('list')).toHaveAttribute('aria-busy', 'true')
    expect(
      screen.getByRole('link', { name: 'San Marcos, TX, United States' }),
    ).toBeInTheDocument()
  })

  it('shows an error with a retry button instead of the results', () => {
    const { onRetry } = renderList({ error: true })

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Could not load sightings',
    )
    expect(screen.queryByRole('list')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
    expect(onRetry).toHaveBeenCalledOnce()
  })
})

describe('SightingList maps', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('has a picture of the place in each row, and no interactive map', () => {
    const { container } = render(
      <MemoryRouter>
        <SightingList
          sightings={mockSightings.slice(0, 3)}
          totalCount={3}
          loading={false}
          error={false}
          onRetry={vi.fn()}
          hasNextPage={false}
          loadingMore={false}
          loadMoreFailed={false}
          onLoadMore={vi.fn()}
        />
      </MemoryRouter>,
    )

    expect(container.querySelectorAll('.map-thumbnail')).toHaveLength(3)
    expect(container.querySelector('.leaflet-container')).toBeNull()
  })

  it('credits OpenStreetMap, which the tiles come from', () => {
    renderList({ sightings: mockSightings.slice(0, 2) })

    expect(
      screen.getByRole('link', { name: 'OpenStreetMap contributors' }),
    ).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright')
  })

  it('has no credit when there are no pictures to credit', () => {
    vi.stubGlobal('navigator', { connection: { saveData: true } })
    renderList({ sightings: mockSightings.slice(0, 2) })

    expect(document.querySelector('.map-thumbnail')).toBeNull()
    expect(
      screen.queryByRole('link', { name: 'OpenStreetMap contributors' }),
    ).not.toBeInTheDocument()
  })

  it('has no credit when no sighting has a position', () => {
    renderList({
      sightings: [{ ...mockSightings[0], latitude: null, longitude: null }],
    })

    expect(
      screen.queryByRole('link', { name: 'OpenStreetMap contributors' }),
    ).not.toBeInTheDocument()
  })
})
