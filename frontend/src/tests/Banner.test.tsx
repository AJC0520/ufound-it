import { render, screen } from '@testing-library/react'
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
})
