/**
 * A single UFO sighting report. Fields mirror the columns of the NUFORC
 * sightings CSV so the same shape can be reused once data comes from the
 * GraphQL backend instead of static mock data.
 */
export interface UfoSighting {
  id: string
  /** ISO 8601 timestamp of when the sighting happened. */
  datetime: string
  city: string
  /** State or region code, empty when the report has none. */
  state: string
  /** Country code, empty when the report has none. */
  country: string
  shape: string
  durationSeconds: number
  /** Free-text description written by the observer. */
  comments: string
  /** ISO 8601 date of when the report was posted. */
  datePosted: string
  latitude: number
  longitude: number
}

// Kept as a runtime list so values read from the URL can be validated.
export const sightingSortOptions = [
  'date-desc',
  'date-asc',
  'city-asc',
  'shape-asc',
] as const

export type SightingSortOption = (typeof sightingSortOptions)[number]

export function isSightingSortOption(
  value: string | null,
): value is SightingSortOption {
  return sightingSortOptions.some((option) => option === value)
}
