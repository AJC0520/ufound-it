import { useEffect, useRef, useState } from 'react'
import { reverseGeocode, type Place } from '../utils/reverse-geocode'

// Long enough for a slow connection, short enough that the user isn't
// left waiting before they are told to fill in the fields themselves.
const LOOKUP_TIMEOUT_MS = 5000

export type LookupStatus = 'idle' | 'loading' | 'partial' | 'failed'

/** The place fields a lookup can leave empty. */
export type MissingField = 'city' | 'country'

/**
 * Looks up the place at a pinned position and passes it to `onPlace`, or
 * null if there is no place there. A failed lookup doesn't call it.
 * A new pin cancels the lookup before it, so a slow answer for an old pin
 * can't fill in the fields.
 *
 * `status` is 'partial' when only one of the city and country was found,
 * and `missing` says which one, so the form can show just that field.
 * It is 'failed' when neither was found, which includes a timeout or no
 * answer at all.
 */
export function useReverseGeocode(onPlace: (place: Place | null) => void) {
  const [status, setStatus] = useState<LookupStatus>('idle')
  // Kept from the answer, not worked out from the fields, so a field the
  // user starts typing in doesn't disappear.
  const [missing, setMissing] = useState<MissingField[]>([])
  const controllerRef = useRef<AbortController | null>(null)

  // The answer arrives renders after the pin, so the latest callback is
  // kept here. Otherwise it would see the form values from pin time.
  const onPlaceRef = useRef(onPlace)
  useEffect(() => {
    onPlaceRef.current = onPlace
  })

  useEffect(() => () => controllerRef.current?.abort(), [])

  async function lookUp(position: [number, number]) {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setStatus('loading')
    setMissing([])
    const timeout = setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS)

    try {
      const place = await reverseGeocode(position, controller.signal)
      if (controllerRef.current !== controller) return
      onPlaceRef.current(place)
      const notFound = (['city', 'country'] as const).filter(
        (field) => !place?.[field],
      )
      setMissing(notFound)
      setStatus(
        notFound.length === 0
          ? 'idle'
          : notFound.length === 1
            ? 'partial'
            : 'failed',
      )
    } catch {
      // A newer pin aborted this lookup and reports its own status.
      if (controllerRef.current !== controller) return
      setStatus('failed')
    } finally {
      clearTimeout(timeout)
    }
  }

  function reset() {
    controllerRef.current?.abort()
    controllerRef.current = null
    setStatus('idle')
    setMissing([])
  }

  return { status, missing, lookUp, reset }
}
