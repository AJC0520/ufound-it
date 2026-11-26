import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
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

  it('clears the search with a keyboard-reachable button', async () => {
    const user = userEvent.setup()
    const onQueryChange = vi.fn()
    render(
      <SearchBar
        query="Oslo"
        onQueryChange={onQueryChange}
        sort="date-desc"
        onSortChange={vi.fn()}
      />,
    )

    await user.click(screen.getByRole('searchbox'))
    await user.tab()
    const clear = screen.getByRole('button', { name: 'Clear search' })
    expect(clear).toHaveFocus()
    await user.keyboard('{Enter}')

    expect(onQueryChange).toHaveBeenCalledWith('')
    expect(screen.getByRole('searchbox')).toHaveFocus()
  })

  it('shows no clear button without a search', () => {
    render(
      <SearchBar
        query=""
        onQueryChange={vi.fn()}
        sort="date-desc"
        onSortChange={vi.fn()}
      />,
    )
    expect(
      screen.queryByRole('button', { name: 'Clear search' }),
    ).not.toBeInTheDocument()
  })
})
