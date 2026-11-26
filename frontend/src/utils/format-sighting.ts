import type { UfoSighting } from '../types/ufo-sighting'
import { countryNameFromCode } from './countries'

export function formatDate(date: string | null) {
  if (!date) return 'Unknown date'

  // A date without a time, like "2001-05-03", is read as midnight UTC,
  // which is the day before west of UTC. Adding a time makes it local,
  // like the dates with a time.
  const parsed = new Date(
    /^\d{4}-\d{2}-\d{2}$/.test(date) ? `${date}T00:00` : date,
  )
  // Intl throws a RangeError for an invalid date.
  if (Number.isNaN(parsed.getTime())) return 'Unknown date'

  return new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(parsed)
}

export function formatDuration(seconds: number | null) {
  if (seconds === null) return 'Unknown'
  if (seconds < 60) return `${seconds} sec`

  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = seconds % 60
  if (remainingSeconds === 0) return `${minutes} min`

  return `${minutes} min ${remainingSeconds} sec`
}

/**
 * Names a country code, e.g. "no" as "Norway". A code that is not an ISO
 * country stays visible in uppercase instead of being hidden behind a
 * guessed name, and a missing one says so.
 */
export function formatCountry(code: string | null) {
  if (!code?.trim()) return 'Unknown country'
  return countryNameFromCode(code.trim()) ?? code.trim().toUpperCase()
}

export function formatLocation(
  sighting: Pick<UfoSighting, 'city' | 'state' | 'country'>,
) {
  const { city, state, country } = sighting
  if (!city && !state && !country) return 'Unknown location'

  return [
    city ?? 'Unknown location',
    state?.toUpperCase(),
    formatCountry(country),
  ]
    .filter(Boolean)
    .join(', ')
}

export function formatShape(shape: string | null) {
  return shape ?? 'Unknown'
}

/**
 * Formats a position as e.g. "59.9139° N, 10.7522° E". Four decimals is
 * about 11 m, finer than the dataset, which places sightings by city.
 */
export function formatCoordinates(
  latitude: number | null,
  longitude: number | null,
) {
  if (latitude === null || longitude === null) return 'Unknown'

  const latitudeText = `${Math.abs(latitude).toFixed(4)}° ${latitude < 0 ? 'S' : 'N'}`
  const longitudeText = `${Math.abs(longitude).toFixed(4)}° ${longitude < 0 ? 'W' : 'E'}`
  return `${latitudeText}, ${longitudeText}`
}
