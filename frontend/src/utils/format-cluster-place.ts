import type { SightingCluster } from '../graphql/queries'
import { formatCountry } from './format-sighting'
import { formatUSState } from './format-us-state'
import { continentForCountryCode } from './format-continent'

const CONTINENT_ZOOM_MAX = 2
const COUNTRY_ZOOM_MAX = 3
const STATE_ZOOM_MAX = 5

function formatPosition(latitude: number, longitude: number) {
  const part = (value: number, positive: string, negative: string) =>
    `${Math.abs(value).toFixed(2)}° ${value >= 0 ? positive : negative}`
  return `${part(latitude, 'N', 'S')}, ${part(longitude, 'E', 'W')}`
}

function withoutParentheticalInfo(value: string | null | undefined) {
  if (!value) return null

  return value
    .replace(/\s*\([^)]*\)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[,;]\s*$/, '')
}

function capitalizePlaceName(value: string | null | undefined) {
  return value?.replace(
    /(^|[\s/'-])(\p{L})/gu,
    (_, separator, letter: string) =>
      separator + letter.toLocaleUpperCase('en'),
  )
}

/** Shows one location level, chosen to match how closely the map is zoomed. */
export function formatClusterPlace(cluster: SightingCluster, zoom: number) {
  const isUnitedStates = cluster.country?.toLowerCase() === 'us'
  const country = cluster.country ? formatCountry(cluster.country) : null
  const state =
    isUnitedStates && cluster.state
      ? withoutParentheticalInfo(formatUSState(cluster.state))
      : withoutParentheticalInfo(cluster.state)
  const city = capitalizePlaceName(withoutParentheticalInfo(cluster.city))

  if (zoom <= CONTINENT_ZOOM_MAX) {
    return (
      continentForCountryCode(cluster.country) ??
      country ??
      state ??
      city ??
      formatPosition(cluster.latitude, cluster.longitude)
    )
  }

  if (zoom <= COUNTRY_ZOOM_MAX) {
    return (
      country ??
      state ??
      city ??
      formatPosition(cluster.latitude, cluster.longitude)
    )
  }

  if (zoom <= STATE_ZOOM_MAX) {
    return (
      (isUnitedStates ? state : null) ??
      country ??
      city ??
      formatPosition(cluster.latitude, cluster.longitude)
    )
  }

  return (
    city ??
    state ??
    country ??
    formatPosition(cluster.latitude, cluster.longitude)
  )
}
