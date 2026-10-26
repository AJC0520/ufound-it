// Nominatim is OpenStreetMap's free geocoder, the same data as the map
// tiles. Its usage policy (https://operations.osmfoundation.org/policies/nominatim/)
// allows at most one request per second for the whole app and asks clients
// not to repeat the same query, which is why requests are spaced out and
// cached below. Browsers send the Referer the policy uses to identify us.
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/reverse'
const MIN_REQUEST_INTERVAL_MS = 1000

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
let nextRequestAt = 0

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(signal.reason)
      },
      { once: true },
    )
  })
}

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

  signal.throwIfAborted()
  const delay = nextRequestAt - Date.now()
  if (delay > 0) await wait(delay, signal)
  nextRequestAt = Date.now() + MIN_REQUEST_INTERVAL_MS

  const params = new URLSearchParams({
    lat,
    lon,
    format: 'jsonv2',
    // City level. More detail would only add streets the form doesn't use.
    zoom: '10',
    'accept-language': 'en',
  })
  const response = await fetch(`${NOMINATIM_URL}?${params}`, { signal })
  if (!response.ok) {
    throw new Error(`Nominatim answered ${response.status}`)
  }
  const data = (await response.json()) as {
    address?: NominatimAddress
    error?: string
  }

  // Nominatim answers {"error": "Unable to geocode"} where it has no place.
  const place = data.address ? placeFromAddress(data.address) : null
  cache.set(key, place)
  return place
}
