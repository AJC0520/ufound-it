import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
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
    expect(within(nav).getByRole('link', { name: 'Profile' })).toHaveAttribute(
      'href',
      '/profile',
    )
    expect(
      within(nav).getByRole('link', { name: 'Report a sighting' }),
    ).toBeVisible()
  })
})

describe('Dark mode toggle', () => {
  function renderBanner() {
    render(
      <MemoryRouter>
        <Banner />
      </MemoryRouter>,
    )
    return screen.getByRole('switch', { name: 'Dark mode' })
  }

  // Stands in for the system setting. jsdom has no matchMedia of its own.
  function setSystemDark(dark: boolean) {
    const listeners = new Set<() => void>()
    const query = {
      matches: dark,
      addEventListener: (_: string, listener: () => void) =>
        listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) =>
        listeners.delete(listener),
    }
    vi.stubGlobal('matchMedia', () => query)
    return (nextDark: boolean) => {
      query.matches = nextDark
      listeners.forEach((listener) => listener())
    }
  }

  afterEach(() => {
    localStorage.clear()
    delete document.documentElement.dataset.theme
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('switches mode, and remembers the choice', async () => {
    const user = userEvent.setup()
    const toggle = renderBanner()
    expect(toggle).toHaveAttribute('aria-checked', 'false')

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem('theme')).toBe('dark')

    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-checked', 'false')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(localStorage.getItem('theme')).toBe('light')
  })

  it('works with the keyboard', async () => {
    const user = userEvent.setup()
    const toggle = renderBanner()

    for (const name of ['UFOund it', 'Profile', 'Report a sighting']) {
      await user.tab()
      expect(screen.getByRole('link', { name })).toHaveFocus()
    }
    await user.tab()
    expect(toggle).toHaveFocus()
    await user.keyboard('{Enter}')
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    await user.keyboard(' ')
    expect(toggle).toHaveAttribute('aria-checked', 'false')
  })

  it('shows the saved choice after a reload', () => {
    localStorage.setItem('theme', 'dark')

    expect(renderBanner()).toHaveAttribute('aria-checked', 'true')
  })

  it('follows the system setting until the user chooses', async () => {
    const changeSystem = setSystemDark(true)
    const toggle = renderBanner()
    expect(toggle).toHaveAttribute('aria-checked', 'true')

    act(() => changeSystem(false))
    expect(toggle).toHaveAttribute('aria-checked', 'false')

    // Chose dark. Following the system now would switch back to light.
    await userEvent.setup().click(toggle)
    act(() => changeSystem(false))
    expect(toggle).toHaveAttribute('aria-checked', 'true')
  })

  it('still switches when storage is blocked', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const toggle = renderBanner()

    await userEvent.setup().click(toggle)

    expect(toggle).toHaveAttribute('aria-checked', 'true')
  })
})
