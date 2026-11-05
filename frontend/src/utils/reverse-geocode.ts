import { nominatimGet } from './nominatim'

/** The place at a position, in the form the sighting form uses. */
export interface Place {
  city: string | null
  /** Only set in the United States, as a code like "TX". */
  state: string | null
  /** Lowercase country code, e.g. "no". */
  country: string | null
}

/** The `address` fields of a Nominatim answer that the form uses. */
export interface NominatimAddress {
  city?: string
  town?: string
  village?: string
  municipality?: string
  hamlet?: string
  /** State code with country prefix, e.g. "US-TX". */
  'ISO3166-2-lvl4'?: string
  country_code?: string
}

export function placeFromAddress(address: NominatimAddress): Place {
  const country = address.country_code?.toLowerCase() ?? null
  // Which of these is set depends on the country and the place's size.
  // Norway, for example, gives only a municipality.
  const city =
    address.city ??
    address.town ??
    address.village ??
    address.municipality ??
    address.hamlet ??
    null
  // The imported US sightings store states as codes, so new ones match.
  const stateCode = address['ISO3166-2-lvl4']?.match(/^US-([A-Z]{2})$/)?.[1]
  return {
    city,
    state: country === 'us' ? (stateCode ?? null) : null,
    country,
  }
}

// Kept for the whole visit, so pinning the same spot twice, or going back
// to a spot, sends no new request.
const cache = new Map<string, Place | null>()

/**
 * Looks up the place at a position. Resolves to null where Nominatim knows
 * no place, such as at sea, and rejects if the request fails or `signal`
 * aborts it.
 */
export async function reverseGeocode(
  [latitude, longitude]: [number, number],
  signal: AbortSignal,
): Promise<Place | null> {
  // Three decimals is about 100 m, plenty for finding the city. It also
  // sends Nominatim a less exact location and makes cache hits likelier.
  const lat = latitude.toFixed(3)
  const lon = longitude.toFixed(3)
  const key = `${lat},${lon}`
  const cached = cache.get(key)
  if (cached !== undefined) return cached

  const params = new URLSearchParams({
    lat,
    lon,
    format: 'jsonv2',
    // City level. More detail would only add streets the form doesn't use.
    zoom: '10',
    'accept-language': 'en',
  })
  const data = await nominatimGet<{
    address?: NominatimAddress
    error?: string
  }>('reverse', params, signal)

  // Nominatim answers {"error": "Unable to geocode"} where it has no place.
  const place = data.address ? placeFromAddress(data.address) : null
  cache.set(key, place)
  return place
}
