import { useSyncExternalStore } from 'react'
import { getSightings, subscribeToSightings } from '../data/sighting-store'

export function useSightings() {
  return useSyncExternalStore(subscribeToSightings, getSightings, getSightings)
}
