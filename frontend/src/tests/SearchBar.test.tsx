import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import SearchBar from '../components/SearchBar'

describe('SearchBar', () => {
  it('renders the current query and sort option', () => {
    render(
      <SearchBar
        query="Oslo"
        onQueryChange={vi.fn()}
        sort="city-asc"
        onSortChange={vi.fn()}
      />,
    )

    expect(
      screen.getByRole('searchbox', { name: 'Search sightings' }),
    ).toHaveValue('Oslo')
    expect(screen.getByRole('combobox', { name: 'Sort by' })).toHaveValue(
      'city-asc',
    )
  })

  it('reports query and sort changes without submitting the form', () => {
    const onQueryChange = vi.fn()
    const onSortChange = vi.fn()
    const { container } = render(
      <SearchBar
        query=""
        onQueryChange={onQueryChange}
        sort="date-desc"
        onSortChange={onSortChange}
      />,
    )

    fireEvent.change(screen.getByRole('searchbox'), {
      target: { value: 'triangle' },
    })
    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: 'shape-asc' },
    })
    fireEvent.submit(container.querySelector('form')!)

    expect(onQueryChange).toHaveBeenCalledWith('triangle')
    expect(onSortChange).toHaveBeenCalledWith('shape-asc')
    expect(container.querySelector('form')).toBeInTheDocument()
  })
})
