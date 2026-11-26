import { countryCodes } from './country-codes.ts'

/** Arguments of the `createSighting` mutation, as GraphQL delivers them. */
export interface CreateSightingInput {
  datetime: string
  city: string
  state?: string | null
  country: string
  shape: string
  durationSeconds: number
  comments: string
  latitude: number
  longitude: number
}

/** Input that passed validation, trimmed and ready to store. */
export interface NewSighting {
  datetime: string
  city: string
  state: string | null
  country: string
  shape: string
  durationSeconds: number
  comments: string
  latitude: number
  longitude: number
}

export interface FieldError {
  field: keyof CreateSightingInput
  message: string
}

export type ValidationResult =
  { ok: true; value: NewSighting } | { ok: false; errors: FieldError[] }

// Text limits match the VARCHAR sizes in db-design/create-tables.sql, so
// valid input never fails on insert.
const MAX_PLACE_LENGTH = 255
const MAX_SHAPE_LENGTH = 100
const MAX_COMMENTS_LENGTH = 2000
const MAX_DURATION_SECONDS = 365 * 24 * 60 * 60
const EARLIEST_YEAR = 1900
// The datetime is local to the observer and has no timezone, so "now"
// can be up to UTC+14 ahead of the server clock.
const MAX_TIMEZONE_AHEAD_MS = 14 * 60 * 60 * 1000

const LOCAL_DATETIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/

/**
 * Checks a user-submitted sighting and collects every problem at once, so
 * the form can show all field errors together instead of one per submit.
 * The rules are those of the report form, so a request sent past the form
 * (with curl, say) cannot store anything the form would block.
 *
 * `knownShapes` are the shapes in the database. The form only offers
 * those, and accepting others would add them to everyone's shape filter.
 */
export function validateCreateSighting(
  input: CreateSightingInput,
  knownShapes: readonly string[],
  now: Date = new Date(),
): ValidationResult {
  const errors: FieldError[] = []

  const requireText = (
    field: 'city' | 'country' | 'shape' | 'comments',
    maxLength: number,
  ): string => {
    const value = input[field].trim()
    if (value === '') {
      errors.push({ field, message: `${field} is required.` })
    } else if (value.length > maxLength) {
      errors.push({
        field,
        message: `${field} must be at most ${maxLength} characters.`,
      })
    }
    return value
  }

  const datetime = normalizeDatetime(input.datetime, now)
  if (typeof datetime !== 'string') {
    errors.push({ field: 'datetime', message: datetime.error })
  }

  // The import script stores places and shapes in lowercase. Doing the
  // same keeps submitted rows consistent with the dataset in the API.
  const city = requireText('city', MAX_PLACE_LENGTH).toLowerCase()
  const country = requireText('country', MAX_PLACE_LENGTH).toLowerCase()
  const shape = requireText('shape', MAX_SHAPE_LENGTH).toLowerCase()
  const comments = requireText('comments', MAX_COMMENTS_LENGTH)

  // The form sends the code of a country from its list, never a name.
  if (country !== '' && !countryCodes.has(country)) {
    errors.push({
      field: 'country',
      message: 'country must be a two-letter ISO 3166-1 code, such as "no".',
    })
  }
  if (
    shape !== '' &&
    shape.length <= MAX_SHAPE_LENGTH &&
    !knownShapes.some((known) => known.toLowerCase() === shape)
  ) {
    errors.push({
      field: 'shape',
      message: 'shape must be one of the shapes listed by the shapes query.',
    })
  }

  // An empty state is treated as "no state", the same as in the imported data.
  const state = input.state?.trim().toLowerCase() || null
  if (state !== null && state.length > MAX_PLACE_LENGTH) {
    errors.push({
      field: 'state',
      message: `state must be at most ${MAX_PLACE_LENGTH} characters.`,
    })
  } else if (state !== null && country !== 'us') {
    // The form only asks for a state in the United States.
    errors.push({
      field: 'state',
      message: 'state can only be given when country is "us".',
    })
  }

  if (
    input.durationSeconds < 1 ||
    input.durationSeconds > MAX_DURATION_SECONDS
  ) {
    errors.push({
      field: 'durationSeconds',
      message: `durationSeconds must be between 1 and ${MAX_DURATION_SECONDS}.`,
    })
  }

  if (!(input.latitude >= -90 && input.latitude <= 90)) {
    errors.push({
      field: 'latitude',
      message: 'latitude must be between -90 and 90.',
    })
  }
  if (!(input.longitude >= -180 && input.longitude <= 180)) {
    errors.push({
      field: 'longitude',
      message: 'longitude must be between -180 and 180.',
    })
  }

  if (errors.length > 0 || typeof datetime !== 'string') {
    return { ok: false, errors }
  }

  return {
    ok: true,
    value: {
      datetime,
      city,
      state,
      country,
      shape,
      durationSeconds: input.durationSeconds,
      comments,
      latitude: input.latitude,
      longitude: input.longitude,
    },
  }
}

/**
 * Returns the datetime with seconds filled in, so all stored values share
 * the `Sighting.datetime` format, or an error message.
 */
function normalizeDatetime(raw: string, now: Date): string | { error: string } {
  const match = LOCAL_DATETIME.exec(raw.trim())
  if (!match) {
    return { error: 'datetime must look like 2005-01-01T00:30 (local time).' }
  }

  const [, year, month, day, hour, minute, second = '00'] = match
  const parts = [year, month, day, hour, minute, second].map(Number)
  const [y, mo, d, h, mi, s] = parts

  // Date.UTC rolls invalid values over (Feb 30 becomes Mar 2), so a
  // round trip that changes any part means the input was not a real time.
  const asUtc = new Date(Date.UTC(y, mo - 1, d, h, mi, s))
  const roundTrip = [
    asUtc.getUTCFullYear(),
    asUtc.getUTCMonth() + 1,
    asUtc.getUTCDate(),
    asUtc.getUTCHours(),
    asUtc.getUTCMinutes(),
    asUtc.getUTCSeconds(),
  ]
  if (roundTrip.some((value, i) => value !== parts[i])) {
    return { error: 'datetime is not a valid date and time.' }
  }

  if (y < EARLIEST_YEAR) {
    return { error: `datetime must be in ${EARLIEST_YEAR} or later.` }
  }
  if (asUtc.getTime() > now.getTime() + MAX_TIMEZONE_AHEAD_MS) {
    return { error: 'datetime cannot be in the future.' }
  }

  return `${year}-${month}-${day}T${hour}:${minute}:${second}`
}
