import { act, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import HomeSplash from '../components/HomeSplash'

describe('HomeSplash', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  function phaseOf(container: HTMLElement) {
    return container.querySelector('.splash')?.getAttribute('data-phase')
  }

  it('has a heading whose name is only the words, not the alien button', () => {
    render(<HomeSplash />)

    expect(
      screen.getByRole('heading', { level: 1, name: 'Something up there?' }),
    ).toBeInTheDocument()
  })

  it('has the alien peeking at first, with no runners', () => {
    const { container } = render(<HomeSplash />)

    expect(phaseOf(container)).toBe('peek')
    expect(container.querySelectorAll('.splash__runner')).toHaveLength(0)
    expect(screen.getByRole('button', { name: 'Poke the alien' })).toBeVisible()
  })

  it('sends out both aliens when the alien is poked', () => {
    const { container } = render(<HomeSplash />)

    fireEvent.click(screen.getByRole('button', { name: 'Poke the alien' }))

    expect(phaseOf(container)).toBe('chase')
    expect(container.querySelectorAll('.splash__runner--green')).toHaveLength(1)
    expect(container.querySelectorAll('.splash__runner--purple')).toHaveLength(
      1,
    )
  })

  it('leaves the box empty after the chase, then the green one returns', () => {
    const { container } = render(<HomeSplash />)
    fireEvent.click(screen.getByRole('button', { name: 'Poke the alien' }))

    act(() => vi.advanceTimersByTime(3799))
    expect(phaseOf(container)).toBe('chase')
    act(() => vi.advanceTimersByTime(1))
    expect(phaseOf(container)).toBe('away')
    expect(container.querySelectorAll('.splash__runner')).toHaveLength(0)

    act(() => vi.advanceTimersByTime(3499))
    expect(phaseOf(container)).toBe('away')
    act(() => vi.advanceTimersByTime(1))
    expect(phaseOf(container)).toBe('peek')
  })

  it('ignores pokes while the aliens are running or away', () => {
    const { container } = render(<HomeSplash />)
    const alien = screen.getByRole('button', { name: 'Poke the alien' })
    fireEvent.click(alien)

    act(() => vi.advanceTimersByTime(3800))
    fireEvent.click(alien)

    expect(alien).toHaveAttribute('aria-disabled', 'true')
    expect(phaseOf(container)).toBe('away')
  })

  it('can be poked again once the green one is back', () => {
    const { container } = render(<HomeSplash />)
    fireEvent.click(screen.getByRole('button', { name: 'Poke the alien' }))
    // Each wait starts after a render, so they are advanced one at a time.
    act(() => vi.advanceTimersByTime(3800))
    act(() => vi.advanceTimersByTime(3500))

    fireEvent.click(screen.getByRole('button', { name: 'Poke the alien' }))

    expect(phaseOf(container)).toBe('chase')
  })

  it('keeps the alien still, and not a button, for reduced motion', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({ matches: true })),
    )
    const { container } = render(<HomeSplash />)

    expect(
      screen.queryByRole('button', { name: 'Poke the alien' }),
    ).not.toBeInTheDocument()
    expect(container.querySelector('.splash__leaner')).toBeInTheDocument()
    expect(phaseOf(container)).toBe('peek')
  })
})
