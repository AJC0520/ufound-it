import type { UfoSighting } from '../types/ufo-sighting'
import { useSightings } from './use-sightings'

/**
 * Looks up a single sighting by id. Wrapped in a hook so the detail page
 * won't need to change when this becomes a GraphQL query.
 */
export function useSighting(id: string | undefined): UfoSighting | undefined {
  const sightings = useSightings()
  return sightings.find((sighting) => sighting.id === id)
}
