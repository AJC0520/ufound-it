import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SightingDetailPage from '../pages/SightingDetailPage'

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

function renderDetailPage(path: string, state?: unknown) {
  return render(
    <MemoryRouter initialEntries={[{ pathname: path, state }]}>
      <Routes>
        <Route path="/sightings/:id" element={<SightingDetailPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('SightingDetailPage', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders sighting details and preserves the originating search link', () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    renderDetailPage('/sightings/1', { fromSearch: '?q=San+Marcos' })

    expect(
      screen.getByRole('heading', { name: 'San Marcos, TX, US' }),
    ).toBeInTheDocument()
    expect(screen.getByText('45 min')).toBeInTheDocument()
    expect(screen.getByText(/This event took place/)).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Back to results' }),
    ).toHaveAttribute('href', '/?q=San+Marcos')
    expect(screen.getByTestId('detail-map')).toHaveAttribute(
      'data-interactive',
      'true',
    )
    expect(screen.getByTestId('detail-map')).toHaveAttribute('data-zoom', '11')
    expect(document.title).toBe('San Marcos, TX, US · UFOund it')
  })

  it('handles missing sightings and links back to the unfiltered list', () => {
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    renderDetailPage('/sightings/missing')

    expect(
      screen.getByRole('heading', { name: 'Sighting not found' }),
    ).toBeInTheDocument()
    expect(
      screen.getByText('There is no sighting with id “missing”.'),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Back to results' }),
    ).toHaveAttribute('href', '/')
    expect(screen.queryByTestId('detail-map')).not.toBeInTheDocument()
    expect(document.title).toBe('Sighting not found · UFOund it')
  })
})
