import type { Page } from '@playwright/test'
import type { NominatimAddress } from '../src/utils/reverse-geocode'

/**
 * Answers the submit form's reverse geocoding with `address` wherever the
 * map is clicked, so tests don't depend on Nominatim or its rate limit.
 * Returns the positions that were looked up.
 */
export async function mockGeocoding(page: Page, address: NominatimAddress) {
  const lookups: { lat: number; lon: number }[] = []

  await page.route('**/nominatim.openstreetmap.org/reverse?**', (route) => {
    const params = new URL(route.request().url()).searchParams
    lookups.push({
      lat: Number(params.get('lat')),
      lon: Number(params.get('lon')),
    })
    return route.fulfill({ json: { address } })
  })

  return lookups
}

/** A match of the place search, as Nominatim answers it. */
export interface MockSearchResult {
  place_id: number
  display_name: string
  lat: string
  lon: string
  address: NominatimAddress
}

/**
 * Answers the submit form's place search with `results`, for any query or
 * for each query (lowercased, as the app sends it). Returns the queries
 * that were sent.
 */
export async function mockPlaceSearch(
  page: Page,
  results: MockSearchResult[] | ((query: string) => MockSearchResult[]),
) {
  const queries: string[] = []

  await page.route('**/nominatim.openstreetmap.org/search?**', (route) => {
    const query = new URL(route.request().url()).searchParams.get('q') ?? ''
    queries.push(query)
    return route.fulfill({
      json: typeof results === 'function' ? results(query) : results,
    })
  })

  return queries
}
