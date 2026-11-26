import { render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import Footer from '../components/Footer'

function renderFooter() {
  render(
    <MemoryRouter>
      <Footer />
    </MemoryRouter>,
  )
}

describe('Footer', () => {
  it('is the page footer and links to every page', () => {
    renderFooter()

    expect(screen.getByRole('contentinfo')).toBeInTheDocument()
    const nav = screen.getByRole('navigation', { name: 'Footer' })
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/', '/submit', '/profile'])
  })

  it('credits where the sightings come from', () => {
    renderFooter()

    expect(
      screen.getByRole('link', {
        name: 'National UFO Reporting Center (NUFORC)',
      }),
    ).toHaveAttribute('href', 'https://nuforc.org/')
  })
})
