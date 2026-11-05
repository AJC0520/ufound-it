import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'
import BackLink from '../components/BackLink'

describe('BackLink', () => {
  it('links to its target and is named by its text, not the arrow', () => {
    render(
      <MemoryRouter>
        <BackLink to={{ pathname: '/', search: '?q=disk' }}>
          Back to results
        </BackLink>
      </MemoryRouter>,
    )

    const link = screen.getByRole('link', { name: 'Back to results' })
    expect(link).toHaveAttribute('href', '/?q=disk')
    expect(link).toHaveTextContent('← Back to results')
  })
})
