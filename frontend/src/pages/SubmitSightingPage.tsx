import { CombinedGraphQLErrors } from '@apollo/client'
import { useMutation } from '@apollo/client/react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import {
  CREATE_SIGHTING_MUTATION,
  type SightingFieldError,
} from '../graphql/mutations'
import LocationPicker from '../components/LocationPicker'
import './SubmitSightingPage.css'

interface FormValues {
  datetime: string
  city: string
  state: string
  country: string
  shape: string
  durationSeconds: string
  comments: string
  latitude: string
  longitude: string
}

type FormErrors = Partial<Record<keyof FormValues, string>>

const initialValues: FormValues = {
  datetime: '',
  city: '',
  state: '',
  country: '',
  shape: '',
  durationSeconds: '',
  comments: '',
  latitude: '',
  longitude: '',
}

function validate(values: FormValues): FormErrors {
  const errors: FormErrors = {}
  const duration = Number(values.durationSeconds)
  const latitude = Number(values.latitude)
  const longitude = Number(values.longitude)

  if (!values.datetime) errors.datetime = 'Enter when you saw the object.'
  if (!values.city.trim()) errors.city = 'Enter the city.'
  if (!values.country.trim()) errors.country = 'Enter the country code.'
  if (!values.shape) errors.shape = 'Choose the closest shape.'
  if (!values.durationSeconds || !Number.isInteger(duration) || duration < 1) {
    errors.durationSeconds = 'Enter a whole number of seconds, at least 1.'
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
    errors[field] = message
  }
  return errors
}

function SubmitSightingPage() {
  const [values, setValues] = useState(initialValues)
  const [errors, setErrors] = useState<FormErrors>({})
  const [submittedId, setSubmittedId] = useState<string>()
  const [saveFailed, setSaveFailed] = useState(false)
  const [createSighting, { loading }] = useMutation(CREATE_SIGHTING_MUTATION)
  // Fixing a field sets its error to undefined but keeps the key, so check
  // the values rather than counting keys.
  const hasErrors = Object.values(errors).some(Boolean)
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
      ?.querySelector<HTMLElement>('[aria-invalid="true"]')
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

  function updatePosition([latitude, longitude]: [number, number]) {
    updateValue('latitude', latitude.toFixed(6))
    updateValue('longitude', longitude.toFixed(6))
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (loading) return
    setSaveFailed(false)
    const nextErrors = validate(values)
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) {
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
            state: values.state.trim() || null,
            country: values.country.trim(),
            shape: values.shape,
            durationSeconds: Number(values.durationSeconds),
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
            aria-describedby={errors.city ? 'sighting-city-error' : undefined}
            required
          />
          {errors.city && (
            <p className="submit-sighting__error" id="sighting-city-error">
              {errors.city}
            </p>
          )}
        </div>
        <div className="submit-sighting__row">
          <div className="submit-sighting__field">
            <label htmlFor="sighting-state">State or region</label>
            <input
              id="sighting-state"
              type="text"
              maxLength={255}
              value={values.state}
              onChange={(event) => updateValue('state', event.target.value)}
            />
          </div>
          <div className="submit-sighting__field">
            <label htmlFor="sighting-country">
              Country code <span aria-hidden="true">*</span>
            </label>
            <input
              id="sighting-country"
              type="text"
              maxLength={2}
              value={values.country}
              onChange={(event) => updateValue('country', event.target.value)}
              aria-invalid={Boolean(errors.country)}
              aria-describedby={
                errors.country ? 'sighting-country-error' : undefined
              }
              required
            />
            {errors.country && (
              <p className="submit-sighting__error" id="sighting-country-error">
                {errors.country}
              </p>
            )}
          </div>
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
              aria-describedby={
                errors.shape ? 'sighting-shape-error' : undefined
              }
              required
            >
              <option value="">Select a shape</option>
              {[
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
              ].map((shape) => (
                <option key={shape} value={shape}>
                  {shape}
                </option>
              ))}
            </select>
            {errors.shape && (
              <p className="submit-sighting__error" id="sighting-shape-error">
                {errors.shape}
              </p>
            )}
          </div>
          <div className="submit-sighting__field">
            <label htmlFor="sighting-duration">
              Duration in seconds <span aria-hidden="true">*</span>
            </label>
            <input
              id="sighting-duration"
              type="number"
              min="1"
              step="1"
              value={values.durationSeconds}
              onChange={(event) =>
                updateValue('durationSeconds', event.target.value)
              }
              aria-invalid={Boolean(errors.durationSeconds)}
              aria-describedby={
                errors.durationSeconds ? 'sighting-duration-error' : undefined
              }
              required
            />
            {errors.durationSeconds && (
              <p
                className="submit-sighting__error"
                id="sighting-duration-error"
              >
                {errors.durationSeconds}
              </p>
            )}
          </div>
        </div>
        <div className="submit-sighting__row">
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
              onChange={(event) => updateValue('latitude', event.target.value)}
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
              onChange={(event) => updateValue('longitude', event.target.value)}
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
        <div className="submit-sighting__location">
          <div>
            <h2>Where did it happen?</h2>
            <p>
              Click the map to place the marker, or enter coordinates above.
            </p>
          </div>
          <LocationPicker
            position={
              values.latitude && values.longitude
                ? [Number(values.latitude), Number(values.longitude)]
                : null
            }
            onPositionChange={updatePosition}
          />
        </div>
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
