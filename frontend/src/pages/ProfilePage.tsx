import { useQuery } from '@apollo/client/react'
import { Link } from 'react-router'
import { Pencil } from 'lucide-react'
import BackLink from '../components/BackLink'
import SightingList from '../components/SightingList'
import { localStorageAuthStorage } from '../graphql/auth-link'
import { PROFILE_QUERY } from '../graphql/queries'
import { useDocumentTitle } from '../hooks/use-document-title'
import { createRetry } from '../utils/create-retry'
import { formatLocation } from '../utils/format-sighting'
import './ProfilePage.css'

function ProfilePage() {
  useDocumentTitle('Profile')
  const hasKey = Boolean(localStorageAuthStorage.getKey())
  const { data, loading, error, refetch } = useQuery(PROFILE_QUERY, {
    skip: !hasKey,
    fetchPolicy: 'network-only',
  })
  const sightings = hasKey ? (data?.me?.sightings ?? []) : []

  return (
    <section className="profile-page" aria-labelledby="profile-heading">
      <BackLink to="/">Back to sightings</BackLink>
      <h1 id="profile-heading">Profile</h1>
      <p className="profile-page__notice">
        This profile belongs to this browser. Clearing site data removes access
        to your submitted sightings.
      </p>
      <SightingList
        heading="Your sightings"
        headingLevel={2}
        sightings={sightings}
        totalCount={sightings.length}
        loading={loading}
        error={Boolean(error)}
        onRetry={createRetry(refetch)}
        hasNextPage={false}
        loadingMore={false}
        loadMoreFailed={false}
        onLoadMore={() => {}}
        renderActions={(sighting) =>
          sighting.ownedByMe ? (
            <Link
              className="sighting-edit"
              to={`/sightings/${sighting.id}/edit`}
              aria-label={`Edit sighting in ${formatLocation(sighting)}`}
            >
              <Pencil size={16} aria-hidden="true" /> Edit
            </Link>
          ) : null
        }
        emptyMessage={
          <>
            You haven't submitted any sightings from this browser yet.{' '}
            <Link to="/submit">Report a sighting</Link>
          </>
        }
      />
    </section>
  )
}

export default ProfilePage
