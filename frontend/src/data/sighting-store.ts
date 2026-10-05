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

export function addSighting(sighting: Omit<UfoSighting, 'id' | 'datePosted'>) {
  const newSighting: UfoSighting = {
    ...sighting,
    id: crypto.randomUUID(),
    datePosted: new Date().toISOString().slice(0, 10),
  }
  sightings = [newSighting, ...sightings]
  listeners.forEach((listener) => listener())
  return newSighting
}
