import { useMutation } from '@apollo/client/react'
import type { ApolloCache } from '@apollo/client'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router'
import {
  CREATE_SIGHTING_MUTATION,
  UPDATE_SIGHTING_MUTATION,
} from '../graphql/mutations'
import type { UfoSighting } from '../types/ufo-sighting'
import { countryCodeFromName, countryNameFromCode } from '../utils/countries'
import type { PlaceResult } from '../utils/place-search'
import type { Place } from '../utils/reverse-geocode'
import {
  datetimeError,
  durationInSeconds,
  hasLocationError,
  initialValues,
  placeFields,
  rateLimitMessage,
  serverFieldErrors,
  validate,
  type FormErrors,
  type FormValues,
  type PlaceField,
} from '../utils/sighting-form'
import { useReverseGeocode } from './use-reverse-geocode'
import { StorageBlockedError } from '../graphql/auth-link'
import { useCreateAnonymousUser } from './use-auth'

export type LocationMode = 'map' | 'manual'

/**
 * State and behavior of the report form: the values, validation, the
 * submit and what happens to focus afterwards. The page only renders it.
 */
export function useSightingForm(sighting?: UfoSighting) {
  const [values, setValues] = useState<FormValues>(() =>
    sighting
      ? {
          datetime: sighting.datetime?.slice(0, 19) ?? '',
          city: sighting.city ?? '',
          state: sighting.state ?? '',
          country: sighting.country
            ? (countryNameFromCode(sighting.country) ?? '')
            : '',
          shape: sighting.shape ?? '',
          duration:
            sighting.durationSeconds == null
              ? ''
              : String(sighting.durationSeconds),
          durationUnit: 'seconds',
          comments: sighting.comments ?? '',
          latitude: sighting.latitude == null ? '' : String(sighting.latitude),
          longitude:
            sighting.longitude == null ? '' : String(sighting.longitude),
        }
      : initialValues,
  )
  const [errors, setErrors] = useState<FormErrors>({})
  const [submittedId, setSubmittedId] = useState<string>()
  const [saveFailed, setSaveFailed] = useState(false)
  const [rateLimited, setRateLimited] = useState<string | null>(null)
  // Trying again won't help here, so the page asks to allow storage instead.
  const [storageBlocked, setStorageBlocked] = useState(false)
  const [locationMode, setLocationMode] = useState<LocationMode>(
    sighting ? 'manual' : 'map',
  )
  // Set when a place is found by name, so the map moves to it.
  const [shownPlace, setShownPlace] = useState<{
    position: [number, number]
  } | null>(null)
  const [createSighting, { loading }] = useMutation(CREATE_SIGHTING_MUTATION)
  const [updateSighting, { loading: updating }] = useMutation(
    UPDATE_SIGHTING_MUTATION,
  )
  const { ensureUser, loading: creatingUser } = useCreateAnonymousUser()
  const navigate = useNavigate()
  const submitting = useRef(false)
  // Only US sightings have a state. The imported data uses US state codes,
  // and other countries' regions don't fit that field.
  const isUnitedStates = countryCodeFromName(values.country) === 'us'

  const formRef = useRef<HTMLFormElement>(null)
  const headingRef = useRef<HTMLHeadingElement>(null)
  // Edits focus their heading when loaded; later moves follow user actions.
  const focusFirstError = useRef(false)
  const focusHeading = useRef(Boolean(sighting))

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

  // Tell the user as soon as they leave the date field, not only on submit.
  // An empty value is left alone, since the browser reports one while the
  // date is half typed. Typing clears the message again (see updateValue).
  function checkDatetime(datetime: string) {
    const message = datetime ? datetimeError(datetime) : undefined
    if (message) setErrors((previous) => ({ ...previous, datetime: message }))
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

  // A place found by name already has its address, so there is nothing to
  // look up. Any lookup still running for an earlier pin is cancelled, so
  // its answer can't overwrite the fields.
  function selectPlace({ position, place }: PlaceResult) {
    lookup.reset()
    updateValue('latitude', position[0].toFixed(6))
    updateValue('longitude', position[1].toFixed(6))
    fillPlace(place)
    setShownPlace({ position })
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (loading || updating || submitting.current) return
    setSaveFailed(false)
    setRateLimited(null)
    setStorageBlocked(false)
    const nextErrors = validate(values)
    setErrors(nextErrors)
    // The form shows country names, but the database stores codes.
    // validate() has already reported a name that has no code.
    const country = countryCodeFromName(values.country)
    if (Object.keys(nextErrors).length > 0 || country === null) {
      if (hasLocationError(nextErrors) || country === null) {
        setLocationMode('manual')
      }
      focusFirstError.current = true
      return
    }

    submitting.current = true
    try {
      if (!sighting) await ensureUser()
      const saveOptions = {
        // The cached lists and map groups don't have the new or moved
        // sighting, and the filter options may lack its shape or country.
        // Dropping them makes the search page fetch fresh ones when it is
        // opened.
        update: (cache: ApolloCache) => {
          cache.evict({ fieldName: 'sightings' })
          cache.evict({ fieldName: 'sightingClusters' })
          cache.evict({ fieldName: 'onThisDay' })
          cache.evict({ fieldName: 'shapes' })
          cache.evict({ fieldName: 'countries' })
        },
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
      }
      if (sighting) {
        const { data } = await updateSighting({
          ...saveOptions,
          variables: { ...saveOptions.variables, id: sighting.id },
        })
        if (!data) throw new Error('updateSighting returned no data')
        // An edit ends on the profile with a message, like a delete does.
        // It replaces the form in the history, so Back does not open it
        // again with the old values.
        navigate('/profile', {
          replace: true,
          state: { sightingUpdated: true },
        })
        return
      }
      const { data } = await createSighting(saveOptions)
      if (!data) throw new Error('createSighting returned no data')
      focusHeading.current = true
      setSubmittedId(data.createSighting.id)
    } catch (error) {
      const fieldErrors = serverFieldErrors(error)
      const limitMessage = rateLimitMessage(error)
      if (error instanceof StorageBlockedError) {
        setStorageBlocked(true)
      } else if (fieldErrors) {
        if (hasLocationError(fieldErrors)) setLocationMode('manual')
        focusFirstError.current = true
        setErrors(fieldErrors)
      } else if (limitMessage) {
        setRateLimited(limitMessage)
      } else {
        setSaveFailed(true)
      }
    } finally {
      submitting.current = false
    }
  }

  function startOver() {
    setValues(initialValues)
    lookup.reset()
    setLocationMode('map')
    setShownPlace(null)
    focusHeading.current = true
    setSubmittedId(undefined)
  }

  return {
    values,
    setValues,
    errors,
    submittedId,
    saveFailed,
    rateLimited,
    storageBlocked,
    saving: loading || updating || creatingUser,
    locationMode,
    setLocationMode,
    isUnitedStates,
    lookupStatus: lookup.status,
    lookupMissing: lookup.missing,
    formRef,
    headingRef,
    updateValue,
    checkDatetime,
    updatePosition,
    selectPlace,
    shownPlace,
    handleSubmit,
    startOver,
  }
}
