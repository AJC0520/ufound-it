import { useQuery } from '@apollo/client/react'
import { Link } from 'react-router'
import ErrorSummary from '../components/ErrorSummary'
import { FormField } from '../components/FormField'
import { fieldProps } from '../utils/field-props'
import LocationSection from '../components/LocationSection'
import BackLink from '../components/BackLink'
import { SHAPES_QUERY } from '../graphql/queries'
import type { UfoSighting } from '../types/ufo-sighting'
import { useDocumentTitle } from '../hooks/use-document-title'
import { useSightingForm } from '../hooks/use-sighting-form'
import { SHAPE_HELP_REPORT } from '../utils/shape-help'
import {
  EARLIEST_DATETIME,
  durationUnits,
  nowForInput,
  type DurationUnit,
} from '../utils/sighting-form'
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

function SubmitSightingPage({ sighting }: { sighting?: UfoSighting } = {}) {
  const editing = Boolean(sighting)
  const { formRef, headingRef, ...form } = useSightingForm(sighting)
  const { values, errors } = form
  const {
    data: shapeData,
    loading: shapesLoading,
    error: shapesError,
  } = useQuery(SHAPES_QUERY)
  const availableShapes = shapeData?.shapes.length
    ? shapeData.shapes
    : fallbackShapes
  const shapes =
    sighting?.shape && !availableShapes.includes(sighting.shape)
      ? [...availableShapes, sighting.shape]
      : availableShapes
  const shapesUnavailable =
    Boolean(shapesError) || shapeData?.shapes.length === 0

  useDocumentTitle(
    form.submittedId
      ? 'Sighting submitted'
      : editing
        ? 'Edit sighting'
        : 'Report a sighting',
  )

  // Only a new report gets this page. A saved edit goes to the profile.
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
      <BackLink to={sighting ? `/sightings/${sighting.id}` : '/'}>
        {editing ? 'Back to sighting' : 'Back to sightings'}
      </BackLink>
      <h1 ref={headingRef} tabIndex={-1}>
        {editing ? 'Edit sighting' : 'Report a sighting'}
      </h1>
      <p className="submit-sighting__intro">
        {editing ? 'Update your report.' : 'Tell us what you saw.'} Fields
        marked with an asterisk are required.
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
            // Without a max, Chrome allows years up to 275760, so the year
            // takes up to six digits before moving on to the time. These
            // are the same limits the form and the server check.
            min={EARLIEST_DATETIME}
            max={nowForInput()}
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
            hint={SHAPE_HELP_REPORT}
          >
            <select
              {...fieldProps(
                'sighting-shape',
                errors.shape,
                [
                  'sighting-shape-hint',
                  shapesUnavailable && 'sighting-shape-status',
                ]
                  .filter(Boolean)
                  .join(' '),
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
          lookupMissing={form.lookupMissing}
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
        {form.storageBlocked && (
          <p className="submit-sighting__summary" role="alert">
            Your sighting could not be saved, because your browser blocks site
            data for this site. Allow it to report sightings.
          </p>
        )}
        {form.rateLimited && (
          <p className="submit-sighting__summary" role="alert">
            Your sighting could not be saved. {form.rateLimited}
          </p>
        )}
        {/* aria-disabled rather than disabled, so keyboard focus stays on
            the button while saving. handleSubmit ignores it meanwhile. */}
        <button
          className="submit-sighting__button"
          type="submit"
          aria-disabled={form.saving}
        >
          {form.saving
            ? editing
              ? 'Saving…'
              : 'Submitting…'
            : editing
              ? 'Save changes'
              : 'Submit sighting'}
        </button>
        {sighting && <Link to={`/sightings/${sighting.id}`}>Cancel</Link>}
      </form>
    </section>
  )
}

export default SubmitSightingPage
