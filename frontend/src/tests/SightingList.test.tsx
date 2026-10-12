import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import SightingList from '../components/SightingList'
import { mockSightings } from '../data/mock-sightings'

vi.mock('../components/SightingMap', () => ({
  default: () => <div data-testid="sighting-map" />,
}))

describe('SightingList', () => {
  it('renders sightings, formatted fields, and detail links', async () => {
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
    expect(screen.getByText(mockSightings[0].comments)).toBeInTheDocument()
    // The map is lazy-loaded, so it appears after the first render.
    expect(await screen.findByTestId('sighting-map')).toBeInTheDocument()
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
