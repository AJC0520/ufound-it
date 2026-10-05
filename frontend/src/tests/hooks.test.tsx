import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockSightings } from '../data/mock-sightings'
import { useDebouncedValue } from '../hooks/use-debounced-value'
import { useSighting } from '../hooks/use-sighting'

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

  it('looks up an existing sighting and returns undefined for an unknown id', () => {
    const { result, rerender } = renderHook(({ id }) => useSighting(id), {
      initialProps: { id: mockSightings[0].id as string | undefined },
    })
    expect(result.current).toEqual(mockSightings[0])

    rerender({ id: 'not-a-sighting' })
    expect(result.current).toBeUndefined()

    rerender({ id: undefined })
    expect(result.current).toBeUndefined()
  })
})
