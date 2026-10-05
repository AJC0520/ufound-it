import { act, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import SearchPage from '../pages/SearchPage'

vi.mock('../components/SightingMap', () => ({
  default: () => <div data-testid="sighting-map" />,
}))

function renderSearchPage(initialEntry = '/') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <SearchPage />
    </MemoryRouter>,
  )
}

describe('SearchPage', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('loads a query from the URL and filters after the debounce delay', () => {
    vi.useFakeTimers()
    renderSearchPage('/?q=Oslo')

    expect(screen.getByRole('searchbox')).toHaveValue('Oslo')
    expect(screen.getByText('1 result')).toBeInTheDocument()

    act(() => vi.advanceTimersByTime(300))

    expect(screen.getByText('1 result')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Oslo, NO' })).toBeInTheDocument()
  })

  it('updates displayed results when the search and sort controls change', () => {
    vi.useFakeTimers()
    renderSearchPage()

    expect(screen.getByRole('combobox', { name: 'Sort by' })).toHaveValue(
      'date-desc',
    )
    expect(screen.getAllByRole('link')[0]).toHaveTextContent('Bergen, NO')

    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'Phoenix' },
    })
    act(() => vi.advanceTimersByTime(300))

    expect(
      screen.getByRole('link', { name: 'Phoenix, AZ, US' }),
    ).toBeInTheDocument()
    expect(screen.getByText('1 result')).toBeInTheDocument()

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } })
    act(() => vi.advanceTimersByTime(300))
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort by' }), {
      target: { value: 'city-asc' },
    })

    const locations = screen
      .getAllByRole('link')
      .map((link) => link.textContent)
    expect(locations[0]).toBe('Bergen, NO')
    expect(locations[1]).toBe('Edna, TX, US')
  })

  it('sorts results oldest first', () => {
    vi.useFakeTimers()
    renderSearchPage()

    fireEvent.change(screen.getByRole('combobox', { name: 'Sort by' }), {
      target: { value: 'date-asc' },
    })

    const locations = screen
      .getAllByRole('link')
      .map((link) => link.textContent)
    expect(locations[0]).toBe('Phoenix, AZ, US')
    expect(locations[1]).toBe('San Marcos, TX, US')
  })

  it('sorts results newest first', () => {
    vi.useFakeTimers()
    renderSearchPage()

    fireEvent.change(screen.getByRole('combobox', { name: 'Sort by' }), {
      target: { value: 'date-desc' },
    })

    const locations = screen
      .getAllByRole('link')
      .map((link) => link.textContent)
    expect(locations[0]).toBe('Bergen, NO')
    expect(locations[1]).toBe('Tromsø, NO')
  })
})
