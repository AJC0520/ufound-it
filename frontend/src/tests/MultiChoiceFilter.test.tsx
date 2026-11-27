import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import MultiChoiceFilter from '../components/MultiChoiceFilter'

const options = [
  { value: 'ca', label: 'Canada', count: 2 },
  { value: 'gb', label: 'United Kingdom', count: 0 },
  { value: 'no', label: 'Norway', count: 4 },
  { value: 'se', label: 'Sweden', count: 0 },
  { value: 'us', label: 'United States', count: 6 },
]

// Holds the selection and open state, like SearchFilters does.
function Filter({
  initialSelected = [],
  countsLoaded = true,
  loading = false,
}: {
  initialSelected?: string[]
  countsLoaded?: boolean
  loading?: boolean
}) {
  const [selected, setSelected] = useState(initialSelected)
  const [open, setOpen] = useState(false)
  return (
    <MultiChoiceFilter
      id="filter-country"
      label="Country"
      options={loading ? [] : options}
      loading={loading}
      countsLoaded={countsLoaded}
      selected={selected}
      open={open}
      onChange={setSelected}
      onOpenChange={setOpen}
      searchable
    />
  )
}

function optionNames() {
  const list = screen.getByRole('group', { name: 'Country options' })
  return within(list)
    .getAllByRole('checkbox')
    .map((checkbox) => checkbox.closest('label')?.textContent)
}

describe('MultiChoiceFilter', () => {
  it('suggests the closest name for a misspelled search, and fills it in', async () => {
    const user = userEvent.setup()
    render(<Filter />)

    await user.click(screen.getByRole('button', { name: 'Country All' }))
    const find = screen.getByLabelText('Find country')
    await user.type(find, 'nroway')
    expect(screen.getByText(/Did you mean/)).toBeVisible()
    expect(screen.queryByText(/No options found/)).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Norway' }))
    expect(find).toHaveValue('Norway')
    expect(find).toHaveFocus()
    expect(optionNames()).toEqual(['Norway (4)'])
    expect(screen.queryByText(/Did you mean/)).not.toBeInTheDocument()
  })

  it('suggests nothing when no name is close', async () => {
    const user = userEvent.setup()
    render(<Filter />)

    await user.click(screen.getByRole('button', { name: 'Country All' }))
    await user.type(screen.getByLabelText('Find country'), 'xyzzyq')
    expect(screen.getByText('No options found.')).toBeVisible()
    expect(screen.queryByText(/Did you mean/)).not.toBeInTheDocument()
  })

  it('says the options are loading, rather than that there are none', async () => {
    const user = userEvent.setup()
    render(<Filter loading countsLoaded={false} />)

    await user.click(screen.getByRole('button', { name: 'Country All' }))
    expect(screen.getByText('Loading options...')).toBeVisible()
    expect(screen.queryByText('No options found.')).not.toBeInTheDocument()
  })

  it('shows only the selection on the button, named with the label', async () => {
    const user = userEvent.setup()
    render(<Filter />)

    const button = screen.getByRole('button', { name: 'Country All' })
    expect(button).toHaveTextContent(/^All$/)

    await user.click(button)
    await user.click(screen.getByRole('checkbox', { name: 'Norway (4)' }))
    await user.click(screen.getByRole('checkbox', { name: 'Canada (2)' }))
    expect(
      screen.getByRole('button', { name: 'Country 2 selected' }),
    ).toHaveTextContent(/^2 selected$/)
  })

  it('lists options without results below the rest, under a heading', async () => {
    const user = userEvent.setup()
    render(<Filter />)

    await user.click(screen.getByRole('button', { name: 'Country All' }))

    expect(optionNames()).toEqual([
      'Canada (2)',
      'Norway (4)',
      'United States (6)',
      'United Kingdom (0)',
      'Sweden (0)',
    ])
    const empty = screen.getByRole('group', {
      name: 'No results with your other filters',
    })
    expect(
      within(empty)
        .getAllByRole('checkbox')
        .map((checkbox) => checkbox.closest('label')?.textContent),
    ).toEqual(['United Kingdom (0)', 'Sweden (0)'])

    // They can still be ticked, and stay where they are until it closes.
    await user.click(screen.getByRole('checkbox', { name: 'Sweden (0)' }))
    expect(
      within(empty).getByRole('checkbox', { name: 'Sweden (0)' }),
    ).toBeChecked()
  })

  it('keeps a selected option without results at the top', async () => {
    const user = userEvent.setup()
    render(<Filter initialSelected={['se']} />)

    await user.click(screen.getByRole('button', { name: 'Country 1 selected' }))

    expect(optionNames()[0]).toBe('Sweden (0)')
    expect(
      within(
        screen.getByRole('group', {
          name: 'No results with your other filters',
        }),
      ).queryByRole('checkbox', { name: /Sweden/ }),
    ).not.toBeInTheDocument()
  })

  it('does not set any apart until the counts have loaded', async () => {
    const user = userEvent.setup()
    render(<Filter countsLoaded={false} />)

    await user.click(screen.getByRole('button', { name: 'Country All' }))

    expect(optionNames()).toHaveLength(options.length)
    // No "(0)" either, which would say the option finds nothing.
    expect(optionNames().every((name) => !name?.includes('('))).toBe(true)
    expect(
      screen.queryByRole('group', {
        name: 'No results with your other filters',
      }),
    ).not.toBeInTheDocument()
  })

  it('lists selected options first when it opens, not while ticking', async () => {
    const user = userEvent.setup()
    render(<Filter initialSelected={['us']} />)

    await user.click(screen.getByRole('button', { name: 'Country 1 selected' }))
    expect(optionNames().slice(0, 3)).toEqual([
      'United States (6)',
      'Canada (2)',
      'Norway (4)',
    ])

    await user.click(screen.getByRole('checkbox', { name: 'Norway (4)' }))
    expect(optionNames().slice(0, 3)).toEqual([
      'United States (6)',
      'Canada (2)',
      'Norway (4)',
    ])

    await user.keyboard('{Escape}')
    await user.click(screen.getByRole('button', { name: 'Country 2 selected' }))
    expect(optionNames().slice(0, 3)).toEqual([
      'Norway (4)',
      'United States (6)',
      'Canada (2)',
    ])
  })
})
