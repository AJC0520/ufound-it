/**
 * A single UFO sighting report, matching `Sighting` in the GraphQL schema.
 * Every field but `id` and the booleans can be null because imported
 * NUFORC rows are incomplete, e.g. about 1,900 have no shape.
 */
export interface UfoSighting {
  id: string
  /** Local time where it was seen, no timezone, e.g. 2005-01-01T00:30:00. */
  datetime: string | null
  city: string | null
  /** State or region code. */
  state: string | null
  /** Country code. */
  country: string | null
  shape: string | null
  durationSeconds: number | null
  /** Free-text description written by the observer. */
  comments: string | null
  /** When the report was posted, same format as `datetime`. */
  datePosted: string | null
  latitude: number | null
  longitude: number | null
  /** True if a user reported it through the app, false if it is from NUFORC. */
  userSubmitted: boolean
  /**
   * True if the city names another country than `country`, so the country
   * and map position may be wrong.
   */
  locationUncertain: boolean
  ownedByMe: boolean
  /** True if the current user has saved it. False without a user key. */
  favoritedByMe: boolean
}

// Kept as a runtime list so values read from the URL can be validated.
export const sightingSortOptions = [
  'date-desc',
  'date-asc',
  'posted-desc',
  'city-asc',
  'shape-asc',
] as const

export type SightingSortOption = (typeof sightingSortOptions)[number]

export function isSightingSortOption(
  value: string | null,
): value is SightingSortOption {
  return sightingSortOptions.some((option) => option === value)
}

/** The `SightingSort` enum values in the GraphQL schema. */
export type SightingSortEnum =
  'DATE_DESC' | 'DATE_ASC' | 'POSTED_DESC' | 'CITY_ASC' | 'SHAPE_ASC'

// The URL keeps the readable lowercase names. A Record makes TypeScript
// fail if a sort option is added without an API value.
export const sightingSortEnum: Record<SightingSortOption, SightingSortEnum> = {
  'date-desc': 'DATE_DESC',
  'date-asc': 'DATE_ASC',
  'posted-desc': 'POSTED_DESC',
  'city-asc': 'CITY_ASC',
  'shape-asc': 'SHAPE_ASC',
}
