import { CombinedGraphQLErrors } from '@apollo/client'
import type { SightingFieldError } from '../graphql/mutations'
import { countryCodeFromName } from './countries'

/** The API stores seconds, so the form converts what the user enters. */
export const durationUnits = {
  seconds: 1,
  minutes: 60,
  hours: 3600,
} as const
export type DurationUnit = keyof typeof durationUnits

// These two match the limits in the backend's validate-sighting.ts. The
// server checks them again, the form only avoids a failed request.
const MAX_DURATION_SECONDS = 365 * 24 * 60 * 60
const EARLIEST_YEAR = 1900

/** The earliest date and time the form accepts, as the input's `min`. */
export const EARLIEST_DATETIME = `${EARLIEST_YEAR}-01-01T00:00`

export interface FormValues {
  datetime: string
  city: string
  state: string
  country: string
  shape: string
  duration: string
  durationUnit: DurationUnit
  comments: string
  latitude: string
  longitude: string
}

export type FormErrors = Partial<Record<keyof FormValues, string>>

/** The fields a map pin can fill in. */
export const placeFields = ['city', 'state', 'country'] as const
export type PlaceField = (typeof placeFields)[number]

export const initialValues: FormValues = {
  datetime: '',
  city: '',
  state: '',
  country: '',
  shape: '',
  duration: '',
  durationUnit: 'minutes',
  comments: '',
  latitude: '',
  longitude: '',
}

export function durationInSeconds(values: FormValues): number {
  return Math.round(
    Number(values.duration) * durationUnits[values.durationUnit],
  )
}

/**
 * The current local time in the format a datetime-local input uses
 * (YYYY-MM-DDTHH:mm). The input holds local time, so toISOString() (UTC)
 * would be off by the timezone offset.
 */
export function nowForInput(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` +
    `T${pad(now.getHours())}:${pad(now.getMinutes())}`
  )
}

/** Rules the browser can check itself. The server checks them again. */
export function datetimeError(datetime: string): string | undefined {
  if (!datetime) return 'Enter when you saw the object.'
  // Same-format strings compare correctly as text.
  if (datetime > nowForInput()) {
    return 'The date and time cannot be in the future.'
  }
  if (Number(datetime.slice(0, 4)) < EARLIEST_YEAR) {
    return `The year must be ${EARLIEST_YEAR} or later.`
  }
}

export function validate(values: FormValues): FormErrors {
  const errors: FormErrors = {}
  const seconds = durationInSeconds(values)
  const latitude = Number(values.latitude)
  const longitude = Number(values.longitude)

  const datetimeMessage = datetimeError(values.datetime)
  if (datetimeMessage) errors.datetime = datetimeMessage
  if (!values.city.trim()) errors.city = 'Enter the city.'
  if (!values.country.trim()) {
    errors.country = 'Enter the country.'
  } else if (!countryCodeFromName(values.country)) {
    errors.country = 'Choose a country from the suggestions.'
  }
  if (!values.shape) errors.shape = 'Choose the closest shape.'
  if (!values.duration || !Number.isFinite(seconds) || seconds < 1) {
    errors.duration = 'Enter how long it lasted, at least 1 second.'
  } else if (seconds > MAX_DURATION_SECONDS) {
    errors.duration = 'The duration can be at most one year.'
  }
  if (!values.comments.trim()) errors.comments = 'Describe what you saw.'
  if (
    !values.latitude ||
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90
  ) {
    errors.latitude = 'Enter a latitude between -90 and 90.'
  }
  if (
    !values.longitude ||
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    errors.longitude = 'Enter a longitude between -180 and 180.'
  }
  return errors
}

/**
 * Turns the server's BAD_USER_INPUT `fieldErrors` into form errors, so the
 * rules only the server checks (text length) show up next to the right
 * field. Returns null for any other kind of error.
 */
export function serverFieldErrors(error: unknown): FormErrors | null {
  if (!CombinedGraphQLErrors.is(error)) return null
  const invalid = error.errors.find(
    (graphQLError) => graphQLError.extensions?.code === 'BAD_USER_INPUT',
  )
  const fieldErrors = invalid?.extensions?.fieldErrors as
    SightingFieldError[] | undefined
  if (!fieldErrors) return null

  const errors: FormErrors = {}
  for (const { field, message } of fieldErrors) {
    // The API counts the duration in seconds, the form shows it as entered.
    errors[field === 'durationSeconds' ? 'duration' : field] = message
  }
  return errors
}

/**
 * The server's message when this network has sent too many sightings or
 * created too many users, which says how long to wait. Returns null for
 * any other kind of error.
 */
export function rateLimitMessage(error: unknown): string | null {
  if (!CombinedGraphQLErrors.is(error)) return null
  const limited = error.errors.find(
    (graphQLError) => graphQLError.extensions?.code === 'RATE_LIMITED',
  )
  return limited?.message ?? null
}

/** Errors on these fields are only visible in the "Type it in" view. */
export function hasLocationError(errors: FormErrors): boolean {
  return Boolean(
    errors.city ||
    errors.country ||
    errors.state ||
    errors.latitude ||
    errors.longitude,
  )
}

/**
 * The fields that can have an error, in page order, with the name the error
 * summary shows for them. Each field's id is `sighting-${field}`.
 */
export const fieldLabels = [
  ['datetime', 'Date and time'],
  ['shape', 'Shape'],
  ['duration', 'Duration'],
  ['city', 'City'],
  ['country', 'Country'],
  ['state', 'State'],
  ['latitude', 'Latitude'],
  ['longitude', 'Longitude'],
  ['comments', 'Description'],
] as const satisfies readonly (readonly [keyof FormValues, string])[]
