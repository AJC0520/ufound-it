import { useQuery } from '@apollo/client/react'
import { HEALTH_QUERY } from '../graphql/queries'
import './BackendStatus.css'

/**
 * Temporary check that the frontend can reach the GraphQL backend.
 * Remove once real queries show whether the backend is up.
 */
function BackendStatus() {
  const { data, loading, error } = useQuery(HEALTH_QUERY)

  let status = 'checking…'
  if (error) status = 'unavailable'
  else if (!loading && data?.health === 'ok') status = 'connected'

  // role="status" makes screen readers announce the change from
  // "checking…" to the result, without moving focus.
  return (
    <p className="backend-status" role="status">
      Backend: {status}
    </p>
  )
}

export default BackendStatus
