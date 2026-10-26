import { useQuery } from '@apollo/client/react'
import { SIGHTING_QUERY } from '../graphql/queries'
import { createRetry } from '../utils/create-retry'

/**
 * Fetches one sighting. `sighting` is null once the load has finished and
 * the backend has no sighting with that id, which is not an `error`.
 */
export function useSighting(id: string) {
  const { data, loading, error, refetch } = useQuery(SIGHTING_QUERY, {
    variables: { id },
  })

  return {
    sighting: data?.sighting ?? null,
    loading,
    error,
    retry: createRetry(refetch),
  }
}
