import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { searchPlaces as SearchPlaces } from '../utils/place-search'

// A real answer for "Trondheim", cut down to what the form uses.
const trondheim = {
  place_id: 123,
  display_name: 'Trondheim, Trøndelag, Norway',
  lat: '63.4305',
  lon: '10.3951',
  address: {
    municipality: 'Trondheim',
    'ISO3166-2-lvl4': 'NO-50',
    country_code: 'no',
  },
}

describe('searchPlaces', () => {
  let searchPlaces: typeof SearchPlaces
  const fetchMock = vi.fn<typeof fetch>()
  const signal = new AbortController().signal

  function answer(body: object) {
    return Promise.resolve(new Response(JSON.stringify(body)))
  }

  beforeEach(async () => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', fetchMock)
    fetchMock.mockImplementation(() => answer([trondheim]))
    // A fresh module per test, so the cache and spacing start empty.
    vi.resetModules()
    ;({ searchPlaces } = await import('../utils/place-search'))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    fetchMock.mockReset()
  })

  it('asks Nominatim for a few matches, in English', async () => {
    await searchPlaces('  Trondheim ', signal)

    const url = new URL(String(fetchMock.mock.calls[0][0]))
    expect(url.origin + url.pathname).toBe(
      'https://nominatim.openstreetmap.org/search',
    )
    expect(Object.fromEntries(url.searchParams)).toEqual({
      q: 'trondheim',
      format: 'jsonv2',
      addressdetails: '1',
      limit: '5',
      'accept-language': 'en',
    })
  })

  it('returns the name, position and place of each match', async () => {
    await expect(searchPlaces('Trondheim', signal)).resolves.toEqual([
      {
        id: '123',
        name: 'Trondheim, Trøndelag, Norway',
        position: [63.4305, 10.3951],
        place: { city: 'Trondheim', state: null, country: 'no' },
      },
    ])
  })

  describe('places with the same name', () => {
    // A real answer for "oslo": Oslo is both a county, whose address has no
    // city, and a municipality with the same name.
    const osloCounty = {
      place_id: 1,
      display_name: 'Oslo, Norway',
      lat: '59.9133',
      lon: '10.7389',
      address: { county: 'Oslo', country_code: 'no' },
    }
    const osloMunicipality = {
      place_id: 2,
      display_name: 'Oslo, Norway',
      lat: '59.9133',
      lon: '10.7390',
      address: { city: 'Oslo', municipality: 'Oslo', country_code: 'no' },
    }

    it('keeps one of them, the one with a city', async () => {
      fetchMock.mockImplementation(() => answer([osloCounty, osloMunicipality]))

      const results = await searchPlaces('oslo', signal)

      expect(results).toHaveLength(1)
      expect(results[0].id).toBe('2')
      expect(results[0].place.city).toBe('Oslo')
    })

    it('keeps the first when both have a city, and the order of the rest', async () => {
      fetchMock.mockImplementation(() =>
        answer([
          trondheim,
          osloMunicipality,
          { ...osloMunicipality, place_id: 3 },
        ]),
      )

      const results = await searchPlaces('oslo', signal)

      expect(results.map((result) => result.id)).toEqual(['123', '2'])
    })

    it('keeps a place without a city when it is the only one', async () => {
      fetchMock.mockImplementation(() => answer([osloCounty]))

      const [result] = await searchPlaces('oslo', signal)

      // The user fills in the city, rather than us guessing it.
      expect(result.place).toEqual({ city: null, state: null, country: 'no' })
    })
  })

  it('returns an empty list where nothing matches', async () => {
    fetchMock.mockImplementation(() => answer([]))

    await expect(searchPlaces('Xyzzy', signal)).resolves.toEqual([])
  })

  it('rejects when Nominatim answers with an error status', async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(new Response('', { status: 503 })),
    )

    await expect(searchPlaces('Trondheim', signal)).rejects.toThrow('503')
  })

  it('sends one request for the same query, whatever its case or spacing', async () => {
    await searchPlaces('Trondheim', signal)
    await searchPlaces('  trondheim ', signal)

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('shares the one second spacing with reverse lookups', async () => {
    const { reverseGeocode } = await import('../utils/reverse-geocode')
    fetchMock.mockImplementation((url) =>
      answer(String(url).includes('/search?') ? [trondheim] : { address: {} }),
    )
    await reverseGeocode([29.76, -95.37], signal)
    const search = searchPlaces('Trondheim', signal)

    await vi.advanceTimersByTimeAsync(999)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    await search
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
