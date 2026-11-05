import { useQuery } from '@apollo/client/react'
import { Link } from 'react-router'
import ErrorSummary from '../components/ErrorSummary'
import { FormField } from '../components/FormField'
import { fieldProps } from '../utils/field-props'
import LocationSection from '../components/LocationSection'
import BackLink from '../components/BackLink'
import { SHAPES_QUERY } from '../graphql/queries'
import { useCreateAnonymousUser } from '../hooks/use-auth'
import { useDocumentTitle } from '../hooks/use-document-title'
import { useSightingForm } from '../hooks/use-sighting-form'
import { durationUnits, type DurationUnit } from '../utils/sighting-form'
import './SubmitSightingPage.css'

// Shown when the shapes can't be loaded, so the form still works.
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

function SubmitSightingPage() {
  const { formRef, headingRef, ...form } = useSightingForm()
  const { values, errors } = form
  const { ensureUser, loading: creatingUser } = useCreateAnonymousUser()
  const submitting = useRef(false)
  const {
    data: shapeData,
    loading: shapesLoading,
    error: shapesError,
  } = useQuery(SHAPES_QUERY)
  const shapes = shapeData?.shapes.length ? shapeData.shapes : fallbackShapes
  const shapesUnavailable =
    Boolean(shapesError) || shapeData?.shapes.length === 0

  useDocumentTitle(
    form.submittedId ? 'Sighting submitted' : 'Report a sighting',
    if (loading || submitting.current) return
    submitting.current = true
      await ensureUser()
    } finally {
      submitting.current = false

  if (form.submittedId) {
    return (
      <section className="submit-sighting">
        <BackLink to="/">Back to sightings</BackLink>
        <h1 ref={headingRef} tabIndex={-1}>
          Sighting submitted
        </h1>
        <p role="status">Your sighting has been added to the collection.</p>
        <div className="submit-sighting__actions">
          <Link
            className="submit-sighting__button"
            to={`/sightings/${form.submittedId}`}
          >
            View your sighting
          </Link>
          <button type="button" onClick={form.startOver}>
            Submit another
          </button>
        </div>
      </section>
    )
  }

  return (
    <section className="submit-sighting">
      <BackLink to="/">Back to sightings</BackLink>
      <h1 ref={headingRef} tabIndex={-1}>
        Report a sighting
      </h1>
      <p className="submit-sighting__intro">
        Tell us what you saw. Fields marked with an asterisk are required.
      </p>
      <form
        ref={formRef}
        className="submit-sighting__form"
        onSubmit={form.handleSubmit}
        noValidate
      >
        <FormField
          id="sighting-datetime"
          label="Date and time"
          required
          error={errors.datetime}
        >
          <input
            {...fieldProps('sighting-datetime', errors.datetime)}
            type="datetime-local"
            value={values.datetime}
            onChange={(event) =>
              form.updateValue('datetime', event.target.value)
            }
            onBlur={(event) => form.checkDatetime(event.target.value)}
            required
          />
        </FormField>
        <div className="submit-sighting__row">
          <FormField
            id="sighting-shape"
            label="Shape"
            required
            error={errors.shape}
          >
            <select
              {...fieldProps(
                'sighting-shape',
                errors.shape,
                shapesUnavailable ? 'sighting-shape-status' : undefined,
              )}
              value={values.shape}
              onChange={(event) =>
                form.updateValue('shape', event.target.value)
              }
              aria-busy={shapesLoading}
              disabled={shapesLoading}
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
          </FormField>
          <FormField
            id="sighting-duration"
            label="Duration"
            required
            error={errors.duration}
          >
            <div className="submit-sighting__duration">
              <input
                {...fieldProps('sighting-duration', errors.duration)}
                type="number"
                min="0"
                step="any"
                value={values.duration}
                onChange={(event) =>
                  form.updateValue('duration', event.target.value)
                }
                required
              />
              <select
                aria-label="Unit"
                value={values.durationUnit}
                onChange={(event) =>
                  form.setValues((previous) => ({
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
          </FormField>
        </div>
        <LocationSection
          values={values}
          errors={errors}
          mode={form.locationMode}
          onModeChange={form.setLocationMode}
          onChange={form.updateValue}
          onPositionChange={form.updatePosition}
          onPlaceSelect={form.selectPlace}
          shownPlace={form.shownPlace}
          lookupStatus={form.lookupStatus}
          isUnitedStates={form.isUnitedStates}
        />
        <FormField
          id="sighting-comments"
          label="Description"
          required
          error={errors.comments}
        >
          <textarea
            {...fieldProps('sighting-comments', errors.comments)}
            rows={6}
            maxLength={2000}
            value={values.comments}
            onChange={(event) =>
              form.updateValue('comments', event.target.value)
            }
            required
          />
        </FormField>
        <ErrorSummary errors={errors} />
        {form.saveFailed && (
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
          aria-disabled={loading || creatingUser}
        >
          {loading || creatingUser ? 'Submitting…' : 'Submit sighting'}
        </button>
      </form>
    </section>
  )
}

export default SubmitSightingPage
