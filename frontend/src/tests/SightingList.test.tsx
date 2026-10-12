import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import SightingList from '../components/SightingList'
import { mockSightings } from '../data/mock-sightings'

vi.mock('../components/SightingMap', () => ({
  default: () => <div data-testid="sighting-map" />,
}))

describe('SightingList', () => {
  it('renders sightings, formatted fields, and detail links', () => {
    render(
      <MemoryRouter initialEntries={['/?q=Texas']}>
        <SightingList sightings={[mockSightings[0]]} />
      </MemoryRouter>,
    )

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

  it('shows fallbacks for fields the API returns as null', () => {
    render(
      <MemoryRouter>
        <SightingList
          sightings={[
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
          ]}
        />
      </MemoryRouter>,
    )

    expect(
      screen.getByRole('link', { name: 'Unknown location' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Unknown date')).toBeInTheDocument()
    expect(screen.getAllByText('Unknown')).toHaveLength(2)
  })

  it('uses plural result text and explains when no sightings match', () => {
    render(
      <MemoryRouter>
        <SightingList sightings={[]} />
      </MemoryRouter>,
    )

    expect(screen.getByText('0 results')).toBeInTheDocument()
    expect(
      screen.getByText(/No sightings match your search/),
    ).toBeInTheDocument()
  })
})
