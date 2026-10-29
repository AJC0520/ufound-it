import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import SkipLink from '../components/SkipLink'

function renderWithMain() {
  render(
    <>
      <SkipLink targetId="main-content" />
      <a href="/">Banner link</a>
      <main id="main-content" tabIndex={-1}>
        <button type="button">First control</button>
      </main>
    </>,
  )
}

describe('SkipLink', () => {
  it('is the first Tab stop', async () => {
    const user = userEvent.setup()
    renderWithMain()

    await user.tab()

    expect(screen.getByRole('link', { name: 'Skip to content' })).toHaveFocus()
  })

  it('moves focus to the main content without changing the route', async () => {
    const user = userEvent.setup()
    renderWithMain()
    const hashBefore = window.location.hash

    await user.tab()
    await user.keyboard('{Enter}')

    expect(screen.getByRole('main')).toHaveFocus()
    // The router reads the hash, so the link must not change it.
    expect(window.location.hash).toBe(hashBefore)

    await user.tab()
    expect(screen.getByRole('button', { name: 'First control' })).toHaveFocus()
  })
})
