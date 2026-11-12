import { useQuery } from '@apollo/client/react'
import { Link, useLocation } from 'react-router'
import { useEffect, useRef, useState } from 'react'
import { Pencil } from 'lucide-react'
import BackLink from '../components/BackLink'
import { UnfavoriteButton } from '../components/FavoriteButton'
import DeleteSightingButton from '../components/DeleteSightingButton'
import MapCredit from '../components/MapCredit'
import SightingList from '../components/SightingList'
import { localStorageAuthStorage } from '../graphql/auth-link'
import { PROFILE_QUERY } from '../graphql/queries'
import { hasMapPictures } from '../utils/map-tile'
import { useDocumentTitle } from '../hooks/use-document-title'
import { createRetry } from '../utils/create-retry'
import { formatLocation } from '../utils/format-sighting'
import './ProfilePage.css'

function ProfilePage() {
  useDocumentTitle('Profile')
  const location = useLocation()
  const arrivedAfterDelete =
    typeof location.state === 'object' &&
    location.state !== null &&
    'sightingDeleted' in location.state &&
    location.state.sightingDeleted === true
  const [deleted, setDeleted] = useState(arrivedAfterDelete)
  const headingRef = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (arrivedAfterDelete) headingRef.current?.focus()
  }, [arrivedAfterDelete])
  // The location of a favorite that could not be removed.
  const [unfavoriteFailed, setUnfavoriteFailed] = useState<string | null>(null)
  const hasKey = Boolean(localStorageAuthStorage.getKey())
  const { data, loading, error, refetch } = useQuery(PROFILE_QUERY, {
    skip: !hasKey,
    fetchPolicy: 'network-only',
  })
  const sightings = hasKey ? (data?.me?.sightings ?? []) : []
  // A favorite that is removed leaves the list at once, since its own state
  // in the cache is what is read, and the list from the server is not asked
  // for again.
  const favorites = hasKey
    ? (data?.me?.favorites ?? []).filter((sighting) => sighting.favoritedByMe)
    : []

  return (
    <section className="profile-page" aria-labelledby="profile-heading">
      <BackLink to="/">Back to sightings</BackLink>
      <h1 id="profile-heading" ref={headingRef} tabIndex={-1}>
        Profile
      </h1>
      {deleted && <p role="status">Your sighting was deleted.</p>}
      <p className="profile-page__notice">
        This profile belongs to this browser. Clearing site data removes access
        to your submitted sightings and favorites.
      </p>
      <SightingList
        heading="Your sightings"
        headingLevel={2}
        showMapCredit={false}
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
            <>
              <Link
                className="sighting-edit"
                to={`/sightings/${sighting.id}/edit`}
                aria-label={`Edit sighting in ${formatLocation(sighting)}`}
              >
                <Pencil size={16} aria-hidden="true" /> Edit
              </Link>
              <DeleteSightingButton
                sighting={sighting}
                onDeleted={() => {
                  setDeleted(true)
                  headingRef.current?.focus()
                }}
              />
            </>
          ) : null
        }
        emptyMessage={
          <>
            You haven't submitted any sightings from this browser yet.{' '}
            <Link to="/submit">Report a sighting</Link>
          </>
        }
      />
      {/* Not shown while loading or after an error, which the list above
          already reports, so they are not announced twice. */}
      {!loading && !error && (
        <SightingList
          heading="Favorites"
          headingId="favorites-heading"
          headingLevel={2}
          sightings={favorites}
          totalCount={favorites.length}
          loading={false}
          error={false}
          onRetry={() => {}}
          hasNextPage={false}
          loadingMore={false}
          loadMoreFailed={false}
          onLoadMore={() => {}}
          showMapCredit={false}
          renderActions={(sighting, titleId) => (
            <UnfavoriteButton
              sighting={sighting}
              describedBy={titleId}
              // The button leaves with the sighting, so focus goes to the
              // heading of the list, which stays.
              onRemove={() => {
                setUnfavoriteFailed(null)
                document.getElementById('favorites-heading')?.focus()
              }}
              onError={() => setUnfavoriteFailed(formatLocation(sighting))}
            />
          )}
          emptyMessage={
            <>
              You haven't saved any favorites yet. Use the Favorite button on a
              sighting to keep it here. <Link to="/">Browse sightings</Link>
            </>
          }
        />
      )}
      {/* The sighting left the list when Unfavorite was pressed and came back
          when the server refused, so without this it would look as if
          nothing was tried. */}
      {unfavoriteFailed && (
        <p className="profile-page__error" role="alert">
          Could not remove the favorite in {unfavoriteFailed}. It is back in the
          list. Try again.
        </p>
      )}
      {/* Once for both lists, at the bottom of the page. */}
      {!loading && !error && hasMapPictures([...sightings, ...favorites]) && (
        <MapCredit />
      )}
    </section>
  )
}

export default ProfilePage
