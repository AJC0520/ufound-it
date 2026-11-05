import { CombinedGraphQLErrors } from '@apollo/client'
import { useMutation, useQuery } from '@apollo/client/react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import {
  CREATE_SIGHTING_MUTATION,
  type SightingFieldError,
} from '../graphql/mutations'
import LocationPicker from '../components/LocationPicker'
import { SHAPES_QUERY } from '../graphql/queries'

import { useReverseGeocode } from '../hooks/use-reverse-geocode'
import {
  countries,
  countryCodeFromName,
  countryNameFromCode,
} from '../utils/countries'
import type { Place } from '../utils/reverse-geocode'
import { useDocumentTitle } from '../hooks/use-document-title'
import './SubmitSightingPage.css'

const fallbackShapes = [
  'circle',
  'cylinder',
  'disk',
  'fireball',
  'formation',
  'light',
  'rectangle',
  'sphere',
  'triangle',
  'other',
]

/** The API stores seconds, so the form converts what the user enters. */
const durationUnits = {
  seconds: 1,
  minutes: 60,
  hours: 3600,
} as const
type DurationUnit = keyof typeof durationUnits
// Matches MAX_DURATION_SECONDS in the backend's validate-sighting.ts.
const MAX_DURATION_SECONDS = 365 * 24 * 60 * 60

function durationInSeconds(values: FormValues): number {
  return Math.round(
    Number(values.duration) * durationUnits[values.durationUnit],
  )
}

interface FormValues {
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

type FormErrors = Partial<Record<keyof FormValues, string>>

/** The fields a map pin can fill in. */
const placeFields = ['city', 'state', 'country'] as const
type PlaceField = (typeof placeFields)[number]

const initialValues: FormValues = {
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

/**
 * The current local time in the format a datetime-local input uses
 * (YYYY-MM-DDTHH:mm). The input holds local time, so toISOString() (UTC)
 * would be off by the timezone offset.
 */
function nowForInput(): string {
  const now = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return (
    `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` +
    `T${pad(now.getHours())}:${pad(now.getMinutes())}`
  )
}

// Matches EARLIEST_YEAR in the backend's validate-sighting.ts.
const EARLIEST_YEAR = 1900

/** Rules the browser can check itself. The server checks them again. */
function datetimeError(datetime: string): string | undefined {
  if (!datetime) return 'Enter when you saw the object.'
  // Same-format strings compare correctly as text.
  if (datetime > nowForInput()) {
    return 'The date and time cannot be in the future.'
  }
  if (Number(datetime.slice(0, 4)) < EARLIEST_YEAR) {
    return `The year must be ${EARLIEST_YEAR} or later.`
  }
}

function validate(values: FormValues): FormErrors {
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
 * rules only the server checks (dates in the future, text length) show up
 * next to the right field. Returns null for any other kind of error.
 */
function serverFieldErrors(error: unknown): FormErrors | null {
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

function SubmitSightingPage() {
  const [values, setValues] = useState(initialValues)
  const [errors, setErrors] = useState<FormErrors>({})
  const [submittedId, setSubmittedId] = useState<string>()
  const [saveFailed, setSaveFailed] = useState(false)
  const [locationMode, setLocationMode] = useState<'map' | 'manual'>('map')
  const [createSighting, { loading }] = useMutation(CREATE_SIGHTING_MUTATION)
  const {
    data: shapeData,
    loading: shapesLoading,
    error: shapesError,
  } = useQuery(SHAPES_QUERY)
  const shapes = shapeData?.shapes.length ? shapeData.shapes : fallbackShapes
  const shapesUnavailable =
    Boolean(shapesError) || shapeData?.shapes.length === 0
  // Fixing a field sets its error to undefined but keeps the key, so check
  // the values rather than counting keys.
  const hasErrors = Object.values(errors).some(Boolean)
  // Only US sightings have a state. The imported data uses US state codes,
  // and other countries' regions don't fit that field.
  const isUnitedStates = countryCodeFromName(values.country) === 'us'

  useDocumentTitle(submittedId ? 'Sighting submitted' : 'Report a sighting')

  const formRef = useRef<HTMLFormElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  // Set by the handlers below, so focus only moves in response to the user,
  // never on the first render.
  const focusFirstError = useRef(false)
  const focusHeading = useRef(false)

  // After a failed submit, screen readers hear the first invalid field
  // together with its error, and keyboard users start fixing it right away.
  // Runs after render so the field already has aria-describedby.
  useEffect(() => {
    if (!focusFirstError.current) return
    focusFirstError.current = false
    formRef.current
      ?.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled)')
      ?.focus()
  }, [errors])

  // Switching between the form and the confirmation removes the focused
  // button, so focus goes to the new heading instead of the page body.
  useEffect(() => {
    if (!focusHeading.current) return
    focusHeading.current = false
    headingRef.current?.focus()
  }, [submittedId])

  function updateValue(field: keyof FormValues, value: string) {
    setValues((previous) => ({ ...previous, [field]: value }))
    setErrors((previous) => ({ ...previous, [field]: undefined }))
  }

  // The pin decides the place. Whatever the fields held before, typed or
  // from an earlier pin, belongs to the old location, so every field is
  // replaced, and emptied where the lookup found nothing (e.g. at sea).
  // The user can still edit the fields after the pin.
  function fillPlace(place: Place | null) {
    const found: Record<PlaceField, string> = {
      city: place?.city ?? '',
      state: place?.state ?? '',
      country: (place?.country && countryNameFromCode(place.country)) ?? '',
    }
    for (const field of placeFields) {
      if (values[field] !== found[field]) updateValue(field, found[field])
    }
  }

  const lookup = useReverseGeocode(fillPlace)

  // Only map clicks look up the place. Typed coordinates would send a
  // request for every keystroke.
  function updatePosition(position: [number, number]) {
    const [latitude, longitude] = position
    updateValue('latitude', latitude.toFixed(6))
    updateValue('longitude', longitude.toFixed(6))
    void lookup.lookUp(position)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (loading) return
    setSaveFailed(false)
    const nextErrors = validate(values)
    setErrors(nextErrors)
    // The form shows country names, but the database stores codes.
    // validate() has already reported a name that has no code.
    const country = countryCodeFromName(values.country)
    if (Object.keys(nextErrors).length > 0 || country === null) {
      if (
        nextErrors.city ||
        nextErrors.country ||
        nextErrors.latitude ||
        nextErrors.longitude ||
        country === null
      ) {
        setLocationMode('manual')
      }
      focusFirstError.current = true
      return
    }

    try {
      const { data } = await createSighting({
        // The cached lists don't contain the new sighting. Dropping them
        // makes the search page fetch fresh results when it is opened.
        update: (cache) => cache.evict({ fieldName: 'sightings' }),
        variables: {
          input: {
            // datetime-local gives local time without timezone, which is
            // the format the API stores.
            datetime: values.datetime,
            city: values.city.trim(),
            // A state typed before switching to another country is hidden,
            // so it isn't sent either.
            state: isUnitedStates ? values.state.trim() || null : null,
            country,
            shape: values.shape,
            durationSeconds: durationInSeconds(values),
            comments: values.comments.trim(),
            latitude: Number(values.latitude),
            longitude: Number(values.longitude),
          },
        },
      })
      if (!data) throw new Error('createSighting returned no data')
      focusHeading.current = true
      setSubmittedId(data.createSighting.id)
    } catch (error) {
      const fieldErrors = serverFieldErrors(error)
      if (fieldErrors) {
        if (
          fieldErrors.city ||
          fieldErrors.country ||
          fieldErrors.state ||
          fieldErrors.latitude ||
          fieldErrors.longitude
        ) {
          setLocationMode('manual')
        }
        focusFirstError.current = true
        setErrors(fieldErrors)
      } else {
        setSaveFailed(true)
      }
    }
  }

  if (submittedId) {
    return (
      <section className="submit-sighting">
        <Link className="submit-sighting__back" to="/">
          Back to sightings
        </Link>
        <h1 ref={headingRef} tabIndex={-1}>
          Sighting submitted
        </h1>
        <p role="status">Your sighting has been added to the collection.</p>
        <div className="submit-sighting__actions">
          <Link
            className="submit-sighting__button"
            to={`/sightings/${submittedId}`}
          >
            View your sighting
          </Link>
          <button
            type="button"
            onClick={() => {
              setValues(initialValues)
              lookup.reset()
              setLocationMode('map')
              focusHeading.current = true
              setSubmittedId(undefined)
            }}
          >
            Submit another
          </button>
        </div>
      </section>
    )
  }

  return (
    <section className="submit-sighting">
      <Link className="submit-sighting__back" to="/">
        Back to sightings
      </Link>
      <h1 ref={headingRef} tabIndex={-1}>
        Report a sighting
      </h1>
      <p className="submit-sighting__intro">
        Tell us what you saw. Fields marked with an asterisk are required.
      </p>
      <form
        ref={formRef}
        className="submit-sighting__form"
        onSubmit={handleSubmit}
        noValidate
      >
        <div className="submit-sighting__field">
          <label htmlFor="sighting-datetime">
            Date and time <span aria-hidden="true">*</span>
          </label>
          <input
            id="sighting-datetime"
            type="datetime-local"
            value={values.datetime}
            onChange={(event) => updateValue('datetime', event.target.value)}
            // Tell the user as soon as they leave the field. Typing clears the message again (see updateValue).
            onBlur={(event) => {
              const message = event.target.value
                ? datetimeError(event.target.value)
                : undefined
              if (message) {
                setErrors((previous) => ({ ...previous, datetime: message }))
              }
            }}
            aria-invalid={Boolean(errors.datetime)}
            aria-describedby={
              errors.datetime ? 'sighting-datetime-error' : undefined
            }
            required
          />
          {errors.datetime && (
            <p className="submit-sighting__error" id="sighting-datetime-error">
              {errors.datetime}
            </p>
          )}
        </div>
        <div className="submit-sighting__row">
          <div className="submit-sighting__field">
            <label htmlFor="sighting-shape">
              Shape <span aria-hidden="true">*</span>
            </label>
            <select
              id="sighting-shape"
              value={values.shape}
              onChange={(event) => updateValue('shape', event.target.value)}
              aria-invalid={Boolean(errors.shape)}
              aria-busy={shapesLoading}
              disabled={shapesLoading}
              aria-describedby={
                [
                  errors.shape && 'sighting-shape-error',
                  shapesUnavailable && 'sighting-shape-status',
                ]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
              required
            >
              <option value="">Select a shape</option>
              {shapes.map((shape) => (
                <option key={shape} value={shape}>
                  {shape}
                </option>
              ))}
            </select>
            {shapesUnavailable && (
              <p id="sighting-shape-status" role="status">
                Could not load shapes. Showing default shapes instead.
              </p>
            )}
            {errors.shape && (
              <p className="submit-sighting__error" id="sighting-shape-error">
                {errors.shape}
              </p>
            )}
          </div>
          <div className="submit-sighting__field">
            <label htmlFor="sighting-duration">
              Duration <span aria-hidden="true">*</span>
            </label>
            <div className="submit-sighting__duration">
              <input
                id="sighting-duration"
                type="number"
                min="0"
                step="any"
                value={values.duration}
                onChange={(event) =>
                  updateValue('duration', event.target.value)
                }
                aria-invalid={Boolean(errors.duration)}
                aria-describedby={
                  errors.duration ? 'sighting-duration-error' : undefined
                }
                required
              />
              <select
                aria-label="Unit"
                value={values.durationUnit}
                onChange={(event) =>
                  setValues((previous) => ({
                    ...previous,
                    durationUnit: event.target.value as DurationUnit,
                  }))
                }
              >
                {Object.keys(durationUnits).map((unit) => (
                  <option key={unit} value={unit}>
                    {unit}
                  </option>
                ))}
              </select>
            </div>
            {errors.duration && (
              <p
                className="submit-sighting__error"
                id="sighting-duration-error"
              >
                {errors.duration}
              </p>
            )}
          </div>
        </div>
        <section
          className="submit-sighting__location"
          aria-labelledby="location-heading"
        >
          <div className="submit-sighting__location-header">
            <h2 id="location-heading">Where did it happen?</h2>
            <p className="submit-sighting__hint">
              Fill in the place, or click the map to fill it in for you.
            </p>
          </div>

          <div
            className="submit-sighting__location-toggle"
            role="group"
            aria-label="Location input method"
          >
            <button
              type="button"
              className={`submit-sighting__toggle-btn${locationMode === 'map' ? ' submit-sighting__toggle-btn--active' : ''}`}
              onClick={() => setLocationMode('map')}
              aria-pressed={locationMode === 'map'}
            >
              Pick on map
            </button>
            <button
              type="button"
              className={`submit-sighting__toggle-btn${locationMode === 'manual' ? ' submit-sighting__toggle-btn--active' : ''}`}
              onClick={() => setLocationMode('manual')}
              aria-pressed={locationMode === 'manual'}
            >
              Type it in
            </button>
          </div>

          <div
            className="submit-sighting__location-grid"
            data-mode={locationMode}
          >
            <div className="submit-sighting__place-fields">
              <div className="submit-sighting__field">
                <label htmlFor="sighting-city">
                  City <span aria-hidden="true">*</span>
                </label>
                <input
                  id="sighting-city"
                  type="text"
                  maxLength={255}
                  value={values.city}
                  onChange={(event) => updateValue('city', event.target.value)}
                  aria-invalid={Boolean(errors.city)}
                  aria-describedby={
                    errors.city ? 'sighting-city-error' : undefined
                  }
                  required
                />
                {errors.city && (
                  <p
                    className="submit-sighting__error"
                    id="sighting-city-error"
                  >
                    {errors.city}
                  </p>
                )}
              </div>
              <div className="submit-sighting__field">
                <label htmlFor="sighting-country">
                  Country <span aria-hidden="true">*</span>
                </label>
                {/* The datalist suggests names as the user types. The browser's
                    own autocomplete is off so its history doesn't crowd them. */}
                <input
                  id="sighting-country"
                  type="text"
                  list="sighting-country-options"
                  autoComplete="off"
                  value={values.country}
                  onChange={(event) =>
                    updateValue('country', event.target.value)
                  }
                  aria-invalid={Boolean(errors.country)}
                  aria-describedby={
                    errors.country ? 'sighting-country-error' : undefined
                  }
                  required
                />
                <datalist id="sighting-country-options">
                  {countries.map(({ code, name }) => (
                    <option key={code} value={name} />
                  ))}
                </datalist>
                {errors.country && (
                  <p
                    className="submit-sighting__error"
                    id="sighting-country-error"
                  >
                    {errors.country}
                  </p>
                )}
              </div>
              {/* After the country in the page order, so it appears where the
                  keyboard focus goes next once "United States" is chosen. */}
              {isUnitedStates && (
                <div className="submit-sighting__field">
                  <label htmlFor="sighting-state">State</label>
                  <input
                    id="sighting-state"
                    type="text"
                    maxLength={255}
                    value={values.state}
                    onChange={(event) =>
                      updateValue('state', event.target.value)
                    }
                  />
                </div>
              )}
              <div className="submit-sighting__row submit-sighting__row--coordinates">
                <div className="submit-sighting__field">
                  <label htmlFor="sighting-latitude">
                    Latitude <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id="sighting-latitude"
                    type="number"
                    min="-90"
                    max="90"
                    step="any"
                    value={values.latitude}
                    onChange={(event) =>
                      updateValue('latitude', event.target.value)
                    }
                    aria-invalid={Boolean(errors.latitude)}
                    aria-describedby={
                      errors.latitude ? 'sighting-latitude-error' : undefined
                    }
                    required
                  />
                  {errors.latitude && (
                    <p
                      className="submit-sighting__error"
                      id="sighting-latitude-error"
                    >
                      {errors.latitude}
                    </p>
                  )}
                </div>
                <div className="submit-sighting__field">
                  <label htmlFor="sighting-longitude">
                    Longitude <span aria-hidden="true">*</span>
                  </label>
                  <input
                    id="sighting-longitude"
                    type="number"
                    min="-180"
                    max="180"
                    step="any"
                    value={values.longitude}
                    onChange={(event) =>
                      updateValue('longitude', event.target.value)
                    }
                    aria-invalid={Boolean(errors.longitude)}
                    aria-describedby={
                      errors.longitude ? 'sighting-longitude-error' : undefined
                    }
                    required
                  />
                  {errors.longitude && (
                    <p
                      className="submit-sighting__error"
                      id="sighting-longitude-error"
                    >
                      {errors.longitude}
                    </p>
                  )}
                </div>
              </div>
            </div>
            <div className="submit-sighting__map-side">
              <LocationPicker
                position={
                  values.latitude && values.longitude
                    ? [Number(values.latitude), Number(values.longitude)]
                    : null
                }
                onPositionChange={updatePosition}
              />
              <p className="submit-sighting__attribution">
                Place names from{' '}
                <a href="https://www.openstreetmap.org/copyright">
                  OpenStreetMap
                </a>{' '}
                via Nominatim.
              </p>
              {(values.city || (values.latitude && values.longitude)) && (
                <p className="submit-sighting__picked-summary">
                  Pinned location:{' '}
                  <strong>
                    {values.city || `${values.latitude}, ${values.longitude}`}
                    {values.state ? `, ${values.state}` : ''}
                    {values.country ? `, ${values.country}` : ''}
                  </strong>
                </p>
              )}
              {/* Always rendered, so screen readers announce changes to it. */}
              <p
                className={`submit-sighting__lookup${lookup.status === 'failed' ? ' submit-sighting__lookup--failed' : ''}`}
                role="status"
              >
                {lookup.status === 'loading' && 'Looking up the place…'}
                {lookup.status === 'failed' &&
                  "Couldn't find the place. Fill in the fields manually."}
              </p>
            </div>
          </div>
        </section>
        <div className="submit-sighting__field">
          <label htmlFor="sighting-comments">
            Description <span aria-hidden="true">*</span>
          </label>
          <textarea
            id="sighting-comments"
            rows={6}
            maxLength={2000}
            value={values.comments}
            onChange={(event) => updateValue('comments', event.target.value)}
            aria-invalid={Boolean(errors.comments)}
            aria-describedby={
              errors.comments ? 'sighting-comments-error' : undefined
            }
            required
          />
          {errors.comments && (
            <p className="submit-sighting__error" id="sighting-comments-error">
              {errors.comments}
            </p>
          )}
        </div>
        {hasErrors && (
          <p className="submit-sighting__summary" role="alert">
            Please correct the highlighted fields.
          </p>
        )}
        {saveFailed && (
          <p className="submit-sighting__summary" role="alert">
            Your sighting could not be saved. Check your connection and try
            again.
          </p>
        )}
        {/* aria-disabled rather than disabled, so keyboard focus stays on
            the button while saving. handleSubmit ignores it meanwhile. */}
        <button
          className="submit-sighting__button"
          type="submit"
          aria-disabled={loading}
        >
          {loading ? 'Submitting…' : 'Submit sighting'}
        </button>
      </form>
    </section>
  )
}

export default SubmitSightingPage
