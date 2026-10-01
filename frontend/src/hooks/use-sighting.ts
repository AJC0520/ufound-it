import { mockSightings } from '../data/mock-sightings'
import type { UfoSighting } from '../types/ufo-sighting'

/**
 * Looks up a single sighting by id. Wrapped in a hook so the detail page
 * won't need to change when this becomes a GraphQL query.
 */
export function useSighting(id: string | undefined): UfoSighting | undefined {
  return mockSightings.find((sighting) => sighting.id === id)
}
