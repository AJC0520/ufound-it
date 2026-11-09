import { nominatimGet } from './nominatim'
import {
  placeFromAddress,
  type NominatimAddress,
  type Place,
} from './reverse-geocode'

/** A place found by name, in the form the sighting form uses. */
export interface PlaceResult {
  id: string
  /** Nominatim's full name for the place, e.g. "Trondheim, Trøndelag, Norway". */
  name: string
  position: [number, number]
  place: Place
}

interface NominatimSearchResult {
  place_id: number
  display_name: string
  lat: string
  lon: string
  address?: NominatimAddress
}

// Kept for the whole visit, so searching for the same name again sends no
// new request. The key ignores case and extra spaces.
const cache = new Map<string, PlaceResult[]>()

/**
 * Searches for places by name. Resolves to an empty list where Nominatim
 * knows no such place, and rejects if the request fails or `signal` aborts
 * it. Only call this when the user asks for a search, not on every
 * keystroke, which Nominatim's usage policy does not allow.
 */
export async function searchPlaces(
  query: string,
  signal: AbortSignal,
): Promise<PlaceResult[]> {
  const key = query.trim().toLowerCase().replace(/\s+/g, ' ')
  const cached = cache.get(key)
  if (cached) return cached

  const params = new URLSearchParams({
    q: key,
    format: 'jsonv2',
    addressdetails: '1',
    limit: '5',
    'accept-language': 'en',
  })
  const data = await nominatimGet<NominatimSearchResult[]>(
    'search',
    params,
    signal,
  )

  const results = data.map((item) => ({
    id: String(item.place_id),
    name: item.display_name,
    position: [Number(item.lat), Number(item.lon)] as [number, number],
    place: placeFromAddress(item.address ?? {}),
  }))
  cache.set(key, results)
  return results
}
