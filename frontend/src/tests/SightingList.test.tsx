import { fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import SightingList from '../components/SightingList'
import { mockSightings } from '../data/mock-sightings'

vi.mock('../components/SightingMap', () => ({
  default: () => <div data-testid="sighting-map" />,
}))

type Props = ComponentProps<typeof SightingList>

// Defaults to loaded results, so each test only states what it changes.
function renderList(props: Partial<Props> = {}) {
  const sightings = props.sightings ?? [mockSightings[0]]
  const onRetry = vi.fn()
  render(
    <MemoryRouter initialEntries={['/?q=Texas']}>
      <SightingList
        sightings={sightings}
        totalCount={sightings.length}
        loading={false}
        error={false}
        onRetry={onRetry}
        {...props}
      />
    </MemoryRouter>,
  )
  return { onRetry }
}

describe('SightingList', () => {
  it('renders sightings, formatted fields, and detail links', () => {
    renderList()

    expect(screen.getByText('1 result')).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'San Marcos, TX, US' }),
    ).toHaveAttribute('href', '/sightings/1')
    expect(screen.getByText('cylinder')).toBeInTheDocument()
    expect(screen.getByText('45 min')).toBeInTheDocument()
    expect(
      screen.getByText(/occurred after a Boy Scout meeting/),
    ).toBeInTheDocument()
    expect(screen.getByTestId('sighting-map')).toBeInTheDocument()
  })

  it('shows the total number of matches, not just the ones loaded', () => {
    renderList({ totalCount: 80328 })

    expect(screen.getByText('80,328 results')).toBeInTheDocument()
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
      screen.getByRole('link', { name: 'San Marcos, TX, US' }),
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
