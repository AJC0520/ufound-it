import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  placeFromAddress,
  type reverseGeocode as ReverseGeocode,
} from '../utils/reverse-geocode'

describe('placeFromAddress', () => {
  it('uses the municipality where there is no city, and no state outside the US', () => {
    // A real answer for Trondheim.
    expect(
      placeFromAddress({
        municipality: 'Trondheim',
        'ISO3166-2-lvl4': 'NO-50',
        country_code: 'no',
      }),
    ).toEqual({ city: 'Trondheim', state: null, country: 'no' })
  })

  it('uses the state code in the United States', () => {
    // A real answer for Houston.
    expect(
      placeFromAddress({
        city: 'Houston',
        'ISO3166-2-lvl4': 'US-TX',
        country_code: 'us',
      }),
    ).toEqual({ city: 'Houston', state: 'TX', country: 'us' })
  })

  it('leaves out what the answer does not have', () => {
    expect(placeFromAddress({})).toEqual({
      city: null,
      state: null,
      country: null,
    })
  })
})

describe('reverseGeocode', () => {
  let reverseGeocode: typeof ReverseGeocode
  const fetchMock = vi.fn<typeof fetch>()
  const signal = new AbortController().signal

  function answer(body: object) {
    return Promise.resolve(new Response(JSON.stringify(body)))
  }

  beforeEach(async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockImplementation(() =>
      answer({ address: { city: 'Houston', country_code: 'us' } }),
    )
    // A fresh module per test, so the cache and spacing start empty.
    vi.resetModules()
    ;({ reverseGeocode } = await import('../utils/reverse-geocode'))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    fetchMock.mockReset()
  })

  it('asks Nominatim for the city at a rounded position, in English', async () => {
    await reverseGeocode([29.760427, -95.369803], signal)

    const url = new URL(String(fetchMock.mock.calls[0][0]))
    expect(url.origin + url.pathname).toBe(
      'https://nominatim.openstreetmap.org/reverse',
    )
    expect(Object.fromEntries(url.searchParams)).toEqual({
      lat: '29.760',
      lon: '-95.370',
      format: 'jsonv2',
      zoom: '10',
      'accept-language': 'en',
    })
  })

  it('returns null where Nominatim knows no place', async () => {
    fetchMock.mockImplementation(() => answer({ error: 'Unable to geocode' }))

    await expect(reverseGeocode([0, -30], signal)).resolves.toBeNull()
  })

  it('rejects when Nominatim answers with an error status', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(new Response('', { status: 503 })),
    )

    await expect(reverseGeocode([29.76, -95.37], signal)).rejects.toThrow('503')
  })

  it('sends one request for the same spot', async () => {
    await reverseGeocode([29.7601, -95.3701], signal)
    await reverseGeocode([29.7602, -95.3702], signal)

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('waits a second between requests', async () => {
    await reverseGeocode([29.76, -95.37], signal)
    const second = reverseGeocode([63.43, 10.39], signal)

    await vi.advanceTimersByTimeAsync(999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await second
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('sends nothing when aborted while waiting', async () => {
    await reverseGeocode([29.76, -95.37], signal)
    const controller = new AbortController()
    const second = reverseGeocode([63.43, 10.39], controller.signal)

    controller.abort()
    await expect(second).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
