import { useQuery } from '@apollo/client/react'
import { SIGHTING_QUERY } from '../graphql/queries'

/**
 * Fetches one sighting. `sighting` is null once the load has finished and
 * the backend has no sighting with that id, which is not an `error`.
 */
export function useSighting(id: string) {
  const { data, loading, error, refetch } = useQuery(SIGHTING_QUERY, {
    variables: { id },
  })

  // A failed refetch is shown through `error`, so the rejected promise
  // needs no handling of its own.
  const retry = () => {
    refetch().catch(() => {})
  }

  return { sighting: data?.sighting ?? null, loading, error, retry }
}
