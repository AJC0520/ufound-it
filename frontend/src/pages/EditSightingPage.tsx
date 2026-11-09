import { useQuery } from '@apollo/client/react'
import { useParams } from 'react-router'
import BackLink from '../components/BackLink'
import { localStorageAuthStorage } from '../graphql/auth-link'
import { SIGHTING_QUERY } from '../graphql/queries'
import { useDocumentTitle } from '../hooks/use-document-title'
import { createRetry } from '../utils/create-retry'
import SubmitSightingPage from './SubmitSightingPage'

function EditSightingPage() {
  const { id = '' } = useParams()
  const hasKey = Boolean(localStorageAuthStorage.getKey())
  const { data, loading, error, refetch } = useQuery(SIGHTING_QUERY, {
    variables: { id },
    skip: !hasKey,
    fetchPolicy: 'network-only',
  })
  useDocumentTitle('Edit sighting')

  if (hasKey && !loading && !error && data?.sighting?.ownedByMe) {
    return <SubmitSightingPage key={id} sighting={data.sighting} />
  }

  return (
    <section className="submit-sighting">
      <BackLink to="/profile">Back to profile</BackLink>
      <h1>Edit sighting</h1>
      {loading ? (
        <p role="status">Loading sighting…</p>
      ) : error ? (
        <div role="alert">
          <p>
            Could not load this sighting. Check your connection and try again.
          </p>
          <button
            type="button"
            className="sighting-results__button"
            onClick={createRetry(refetch)}
          >
            Try again
          </button>
        </div>
      ) : (
        <p role="alert">
          Only the browser that submitted this sighting can edit it.
        </p>
      )}
    </section>
  )
}

export default EditSightingPage
