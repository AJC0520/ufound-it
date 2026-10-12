import type { UfoSighting } from '../types/ufo-sighting'

export function formatDate(date: string | null) {
  if (!date) return 'Unknown date'

  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
  }).format(new Date(date))
}

export function formatDuration(seconds: number | null) {
  if (seconds === null) return 'Unknown'
  if (seconds < 60) return `${seconds} sec`

  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = seconds % 60
  if (remainingSeconds === 0) return `${minutes} min`

  return `${minutes} min ${remainingSeconds} sec`
}

export function formatLocation(sighting: UfoSighting) {
  const city = sighting.city ?? 'Unknown location'
  const region = [sighting.state, sighting.country]
    .filter(Boolean)
    .join(', ')
    .toUpperCase()

  return region ? `${city}, ${region}` : city
}

export function formatShape(shape: string | null) {
  return shape ?? 'Unknown'
}
