import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useDebouncedValue } from '../hooks/use-debounced-value'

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
})
