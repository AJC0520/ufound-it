import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import Banner from '../components/Banner'

describe('Banner', () => {
  it('shows the UFOund it site title', () => {
    render(
      <MemoryRouter>
        <Banner />
      </MemoryRouter>,
    )

    expect(screen.getByRole('link', { name: 'UFOund it' })).toHaveAttribute(
      'href',
      '/',
    )
  })

  it('puts the site links in a navigation landmark', () => {
    render(
      <MemoryRouter>
        <Banner />
      </MemoryRouter>,
    )

    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(within(nav).getByRole('link', { name: 'UFOund it' })).toBeVisible()
    expect(
      within(nav).getByRole('link', { name: 'Report a sighting' }),
    ).toBeVisible()
  })
})
