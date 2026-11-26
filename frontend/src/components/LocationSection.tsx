import type { LocationMode } from '../hooks/use-sighting-form'
import type { LookupStatus, MissingField } from '../hooks/use-reverse-geocode'
import type { PlaceResult } from '../utils/place-search'
import { countries } from '../utils/countries'
import type { FormErrors, FormValues } from '../utils/sighting-form'
import { fieldProps } from '../utils/field-props'
import { useMediaQuery } from '../hooks/use-media-query'
import { FormField } from './FormField'
import LocationPicker from './LocationPicker'
import PlaceSearch from './PlaceSearch'

interface LocationSectionProps {
  values: FormValues
  errors: FormErrors
  mode: LocationMode
  onModeChange: (mode: LocationMode) => void
  onChange: (field: keyof FormValues, value: string) => void
  onPositionChange: (position: [number, number]) => void
  onPlaceSelect: (result: PlaceResult) => void
  shownPlace: { position: [number, number] } | null
  lookupStatus: LookupStatus
  /** What the last pin couldn't find, shown under the map on phones. */
  lookupMissing: MissingField[]
  isUnitedStates: boolean
}

const MISSING_CLASS = 'submit-sighting__place-field--missing'
// The same width as in SubmitSightingPage.css, where phones get the toggle.
const PHONE = '(max-width: 640px)'

/** The place of the sighting: typed fields on one side, a map on the other. */
function LocationSection({
  values,
  errors,
  mode,
  onModeChange,
  onChange,
  onPositionChange,
  onPlaceSelect,
  shownPlace,
  lookupStatus,
  lookupMissing,
  isUnitedStates,
}: LocationSectionProps) {
  // Phones show either the map or the fields. After a pin that found the
  // country but not the city, the City field is shown under the map too,
  // since switching to "Type it in" by itself would be annoying after a
  // pin by mistake. Desktop shows every field anyway.
  const showMissing = lookupStatus === 'partial'
  const missingClass = (field: MissingField) =>
    showMissing && lookupMissing.includes(field) ? MISSING_CLASS : undefined

  // Shown under the map on phones, so it comes after the map in the page
  // too. Otherwise Tab and screen readers would reach City before the map
  // above it. Desktop keeps the fields first, in the left column.
  const phone = useMediaQuery(PHONE)
  const fieldsAfterMap = phone && mode === 'map' && showMissing

  const placeFields = (
    <div key="fields" className="submit-sighting__place-fields">
      <FormField
        id="sighting-city"
        label="City"
        required
        error={errors.city}
        className={missingClass('city')}
      >
        <input
          {...fieldProps('sighting-city', errors.city)}
          type="text"
          maxLength={255}
          value={values.city}
          onChange={(event) => onChange('city', event.target.value)}
          required
        />
      </FormField>
      <FormField
        id="sighting-country"
        label="Country"
        required
        error={errors.country}
        className={missingClass('country')}
      >
        {/* The datalist suggests names as the user types. The browser's
            own autocomplete is off so its history doesn't crowd them. */}
        <input
          {...fieldProps('sighting-country', errors.country)}
          type="text"
          list="sighting-country-options"
          autoComplete="off"
          value={values.country}
          onChange={(event) => onChange('country', event.target.value)}
          required
        />
        <datalist id="sighting-country-options">
          {countries.map(({ code, name }) => (
            <option key={code} value={name} />
          ))}
        </datalist>
      </FormField>
      {/* After the country in the page order, so it appears where the
          keyboard focus goes next once "United States" is chosen. */}
      {isUnitedStates && (
        <FormField id="sighting-state" label="State" error={errors.state}>
          <input
            {...fieldProps('sighting-state', errors.state)}
            type="text"
            maxLength={255}
            value={values.state}
            onChange={(event) => onChange('state', event.target.value)}
          />
        </FormField>
      )}
      <div className="submit-sighting__row submit-sighting__row--coordinates">
        <FormField
          id="sighting-latitude"
          label="Latitude"
          required
          error={errors.latitude}
        >
          <input
            {...fieldProps('sighting-latitude', errors.latitude)}
            type="number"
            min="-90"
            max="90"
            step="any"
            value={values.latitude}
            onChange={(event) => onChange('latitude', event.target.value)}
            required
          />
        </FormField>
        <FormField
          id="sighting-longitude"
          label="Longitude"
          required
          error={errors.longitude}
        >
          <input
            {...fieldProps('sighting-longitude', errors.longitude)}
            type="number"
            min="-180"
            max="180"
            step="any"
            value={values.longitude}
            onChange={(event) => onChange('longitude', event.target.value)}
            required
          />
        </FormField>
      </div>
    </div>
  )

  const mapSide = (
    <div key="map" className="submit-sighting__map-side">
      <LocationPicker
        position={
          values.latitude && values.longitude
            ? [Number(values.latitude), Number(values.longitude)]
            : null
        }
        onPositionChange={onPositionChange}
        showPlace={shownPlace}
      />
      <p className="submit-sighting__attribution">
        Place names from{' '}
        <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> via
        Nominatim.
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
        className={`submit-sighting__lookup${lookupStatus === 'failed' ? ' submit-sighting__lookup--failed' : ''}`}
        role="status"
      >
        {lookupStatus === 'loading' && 'Looking up the place…'}
        {lookupStatus === 'partial' &&
          `Couldn't find the ${lookupMissing.join(' or ')}. Fill it in yourself.`}
        {lookupStatus === 'failed' &&
          "Couldn't find the place. Fill in the fields manually."}
      </p>
    </div>
  )

  return (
    <section
      className="submit-sighting__location"
      aria-labelledby="location-heading"
    >
      <div className="submit-sighting__location-header">
        <h2 id="location-heading">Where did it happen?</h2>
        <p className="submit-sighting__hint">
          Search for the place, click the map, or fill it in yourself.
        </p>
      </div>

      <div
        className="submit-sighting__location-toggle"
        role="group"
        aria-label="Location input method"
      >
        <button
          type="button"
          className={`submit-sighting__toggle-btn${mode === 'map' ? ' submit-sighting__toggle-btn--active' : ''}`}
          onClick={() => onModeChange('map')}
          aria-pressed={mode === 'map'}
        >
          Pick on map
        </button>
        <button
          type="button"
          className={`submit-sighting__toggle-btn${mode === 'manual' ? ' submit-sighting__toggle-btn--active' : ''}`}
          onClick={() => onModeChange('manual')}
          aria-pressed={mode === 'manual'}
        >
          Type it in
        </button>
      </div>

      <PlaceSearch onSelect={onPlaceSelect} />

      <div
        className="submit-sighting__location-grid"
        data-mode={mode}
        data-show-missing={showMissing || undefined}
      >
        {fieldsAfterMap ? [mapSide, placeFields] : [placeFields, mapSide]}
      </div>
    </section>
  )
}

export default LocationSection
