import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useDebouncedValue } from '../hooks/use-debounced-value'
import { useDocumentTitle } from '../hooks/use-document-title'

describe('sighting hooks', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('returns a value only after it remains unchanged for the delay', () => {
    vi.useFakeTimers()
    const { result, rerender } = renderHook(
      ({ value }) => useDebouncedValue(value, 300),
      { initialProps: { value: 'first' } },
    )

    rerender({ value: 'second' })
    act(() => vi.advanceTimersByTime(299))
    expect(result.current).toBe('first')

    act(() => vi.advanceTimersByTime(1))
    expect(result.current).toBe('second')
  })

  it('sets the page title and restores the previous one on unmount', () => {
    document.title = 'Before'
    const { rerender, unmount } = renderHook(
      ({ title }) => useDocumentTitle(title),
      { initialProps: { title: 'First' } },
    )
    expect(document.title).toBe('First · UFOund it')

    rerender({ title: 'Second' })
    expect(document.title).toBe('Second · UFOund it')

    unmount()
    expect(document.title).toBe('Before')
  })
})
