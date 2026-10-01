import type { UfoSighting } from '../types/ufo-sighting'

export function formatDate(date: string) {
  return new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
  }).format(new Date(date))
}

export function formatDuration(seconds: number) {
  if (seconds < 60) return `${seconds} sec`

  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = seconds % 60
  if (remainingSeconds === 0) return `${minutes} min`

  return `${minutes} min ${remainingSeconds} sec`
}

export function formatLocation(sighting: UfoSighting) {
  const region = [sighting.state, sighting.country]
    .filter(Boolean)
    .join(', ')
    .toUpperCase()

  return region ? `${sighting.city}, ${region}` : sighting.city
}
