import { useEffect, useRef, useState } from 'react'
import { reverseGeocode, type Place } from '../utils/reverse-geocode'

// Long enough for a slow connection, short enough that the user isn't
// left waiting before they are told to fill in the fields themselves.
const LOOKUP_TIMEOUT_MS = 5000

export type LookupStatus = 'idle' | 'loading' | 'failed'

/**
 * Looks up the place at a pinned position and passes it to `onPlace`, or
 * null if there is no place there. A failed lookup doesn't call it.
 * A new pin cancels the lookup before it, so a slow answer for an old pin
 * can't fill in the fields. `status` is 'failed' when no city and country
 * were found, which includes a timeout or no answer at all.
 */
export function useReverseGeocode(onPlace: (place: Place | null) => void) {
  const [status, setStatus] = useState<LookupStatus>('idle')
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
    const timeout = setTimeout(() => controller.abort(), LOOKUP_TIMEOUT_MS)

    try {
      const place = await reverseGeocode(position, controller.signal)
      if (controllerRef.current !== controller) return
      onPlaceRef.current(place)
      setStatus(place?.city && place.country ? 'idle' : 'failed')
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
  }

  return { status, lookUp, reset }
}
