// Nominatim is OpenStreetMap's free geocoder, the same data as the map
// tiles. Its usage policy (https://operations.osmfoundation.org/policies/nominatim/)
// allows at most one request per second for the whole app, asks clients not
// to repeat the same query, and forbids searching on every keystroke. That
// is why every request goes through here, where they are spaced out, and
// why callers cache their answers. Browsers send the Referer the policy
// uses to identify us.
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org'
const MIN_REQUEST_INTERVAL_MS = 1000

// Shared by place search and reverse lookups, since the limit is for both.
let nextRequestAt = 0

function wait(ms: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer)
        reject(signal.reason)
      },
      { once: true },
    )
  })
}

/**
 * Sends a request to Nominatim at most one second after the previous one
 * and resolves to the parsed answer. Rejects if the request fails or
 * `signal` aborts it, which also cancels it while it waits for its turn.
 */
export async function nominatimGet<T>(
  endpoint: 'reverse' | 'search',
  params: URLSearchParams,
  signal: AbortSignal,
): Promise<T> {
  signal.throwIfAborted()
  const delay = nextRequestAt - Date.now()
  if (delay > 0) await wait(delay, signal)
  nextRequestAt = Date.now() + MIN_REQUEST_INTERVAL_MS

  const response = await fetch(`${NOMINATIM_URL}/${endpoint}?${params}`, {
    signal,
  })
  if (!response.ok) {
    throw new Error(`Nominatim answered ${response.status}`)
  }
  return (await response.json()) as T
}
