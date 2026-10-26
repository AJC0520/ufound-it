/**
 * Turns a query's `refetch` into a retry callback for an error message's
 * button. A failed refetch is shown through the query's `error`, so the
 * rejected promise needs no handling of its own.
 */
export function createRetry(refetch: () => Promise<unknown>) {
  return () => {
    refetch().catch(() => {})
  }
}
