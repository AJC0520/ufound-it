import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import Banner from '../components/Banner'

describe('Banner', () => {
  it('shows the UFOund it site title', () => {
    render(<Banner />)

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      'UFOund it',
    )
  })
})
