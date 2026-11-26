import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import NotFoundPage from '../pages/NotFoundPage'

describe('NotFoundPage', () => {
  it('says the page was not found and links back', () => {
    render(
      <MemoryRouter>
        <NotFoundPage />
      </MemoryRouter>,
    )

    expect(
      screen.getByRole('heading', { level: 1, name: 'Page not found' }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Search sightings' }),
    ).toHaveAttribute('href', '/')
    expect(
      screen.getByRole('link', { name: 'Report a sighting' }),
    ).toHaveAttribute('href', '/submit')
  })

  it('sets the page title', () => {
    render(
      <MemoryRouter>
        <NotFoundPage />
      </MemoryRouter>,
    )

    expect(document.title).toBe('Page not found · UFOund it')
  })
})
