import type { SightingSortOption, UfoSighting } from '../types/ufo-sighting'

/**
 * Keeps sightings whose city, shape or comment contains the query,
 * case-insensitively. An empty query matches everything.
 */
export function filterSightings(
  sightings: UfoSighting[],
  query: string,
): UfoSighting[] {
  const normalizedQuery = query.trim().toLowerCase()
  if (normalizedQuery === '') return sightings

  return sightings.filter((sighting) =>
    [sighting.city, sighting.shape, sighting.comments].some((field) =>
      field?.toLowerCase().includes(normalizedQuery),
    ),
  )
}

const comparators: Record<
  SightingSortOption,
  (a: UfoSighting, b: UfoSighting) => number
> = {
  // ISO 8601 strings sort chronologically when compared as strings.
  'date-desc': (a, b) => (b.datetime ?? '').localeCompare(a.datetime ?? ''),
  'date-asc': (a, b) => (a.datetime ?? '').localeCompare(b.datetime ?? ''),
  'city-asc': (a, b) => (a.city ?? '').localeCompare(b.city ?? ''),
  'shape-asc': (a, b) => (a.shape ?? '').localeCompare(b.shape ?? ''),
}

/** Returns a sorted copy so the caller's array is never mutated. */
export function sortSightings(
  sightings: UfoSighting[],
  sort: SightingSortOption,
): UfoSighting[] {
  return [...sightings].sort(comparators[sort])
}

export function searchSightings(
  sightings: UfoSighting[],
  query: string,
  sort: SightingSortOption,
): UfoSighting[] {
  return sortSightings(filterSightings(sightings, query), sort)
}
