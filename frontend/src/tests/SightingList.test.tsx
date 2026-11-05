import { act, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import SightingList from '../components/SightingList'
import { formatLocation } from '../utils/format-sighting'
import { mockSightings } from './mock-sightings'

vi.mock('../components/SightingMap', () => ({
  default: () => <div data-testid="sighting-map" />,
}))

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
  it('renders sightings, formatted fields, and detail links', async () => {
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
    // The map is lazy-loaded, so it appears after the first render.
    expect(await screen.findByTestId('sighting-map')).toBeInTheDocument()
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
        },
      ],
    })

    expect(
      screen.getByRole('link', { name: 'Unknown location' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Unknown date')).toBeInTheDocument()
    expect(screen.getAllByText('Unknown')).toHaveLength(2)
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

/**
 * jsdom has no IntersectionObserver, so this stands in for it and lets a
 * test decide when an element scrolls into view.
 */
class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = []
  callback: IntersectionObserverCallback
  options?: IntersectionObserverInit
  element: Element | null = null
  disconnected = false

  constructor(
    callback: IntersectionObserverCallback,
    options?: IntersectionObserverInit,
  ) {
    this.callback = callback
    this.options = options
    FakeIntersectionObserver.instances.push(this)
  }

  observe(element: Element) {
    this.element = element
  }

  disconnect() {
    this.disconnected = true
  }

  scrollIntoView() {
    act(() =>
      this.callback(
        [
          {
            isIntersecting: true,
            target: this.element,
          } as IntersectionObserverEntry,
        ],
        this as unknown as IntersectionObserver,
      ),
    )
  }
}

describe('SightingList maps', () => {
  beforeEach(() => {
    FakeIntersectionObserver.instances = []
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('only loads a map once its row is near the viewport', async () => {
    renderList({ sightings: mockSightings.slice(0, 3) })

    // One observer per row, and no map until a row comes into view.
    expect(FakeIntersectionObserver.instances).toHaveLength(3)
    expect(FakeIntersectionObserver.instances[0].options?.rootMargin).toBe(
      '200px',
    )
    expect(screen.queryByTestId('sighting-map')).not.toBeInTheDocument()

    FakeIntersectionObserver.instances[0].scrollIntoView()

    expect(await screen.findAllByTestId('sighting-map')).toHaveLength(1)
    // The map stays once loaded, so it is not fetched again on scrolling.
    expect(FakeIntersectionObserver.instances[0].disconnected).toBe(true)
    expect(FakeIntersectionObserver.instances[1].disconnected).toBe(false)
  })
})
