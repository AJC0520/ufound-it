import { mockSightings } from './mock-sightings'
import type { UfoSighting } from '../types/ufo-sighting'

let sightings = [...mockSightings]
const listeners = new Set<() => void>()

export function getSightings(): UfoSighting[] {
  return sightings
}

export function subscribeToSightings(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/**
 * Adds a sighting the backend has already stored. The list and detail
 * pages still read from this store, so without it a new sighting would
 * not show up until those pages fetch from GraphQL.
 */
export function addSighting(sighting: UfoSighting) {
  sightings = [sighting, ...sightings]
  listeners.forEach((listener) => listener())
}
