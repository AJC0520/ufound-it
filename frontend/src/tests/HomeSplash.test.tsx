import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import HomeSplash from '../components/HomeSplash'

// It needs a router and Apollo, which the heading doesn't.
vi.mock('../components/HomeDiscover', () => ({ default: () => null }))

describe('HomeSplash', () => {
  it('has a heading whose name is only the words, not the alien button', () => {
    render(<HomeSplash />)

    expect(
      screen.getByRole('heading', { level: 1, name: 'Something up there?' }),
    ).toBeInTheDocument()
  })
})
