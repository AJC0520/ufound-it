import { useQuery } from '@apollo/client/react'
import { Heart, Info, Pencil, Telescope } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import BackLink from '../components/BackLink'
import DeleteSightingButton from '../components/DeleteSightingButton'
import { UnfavoriteButton } from '../components/FavoriteButton'
import SightingList from '../components/SightingList'
import { localStorageAuthStorage } from '../graphql/auth-link'
import { PROFILE_QUERY } from '../graphql/queries'
import { useDocumentTitle } from '../hooks/use-document-title'
import { createRetry } from '../utils/create-retry'
import { formatLocation } from '../utils/format-sighting'
import './ProfilePage.css'

/**
 * What a list shows when it has nothing: an icon, a sentence on why, and the
 * way to fill it. The action is a link, since it opens another page.
 */
function EmptyState({
  icon,
  children,
}: {
  icon: ReactNode
  children: ReactNode
}) {
  return (
    <div className="profile-empty">
      <span className="profile-empty__icon" aria-hidden="true">
        {icon}
      </span>
      {children}
    </div>
  )
}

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
      <header className="profile-page__header">
        <h1 id="profile-heading" ref={headingRef} tabIndex={-1}>
          Profile
        </h1>
        {deleted && (
          <p className="profile-page__status" role="status">
            Your sighting was deleted.
          </p>
        )}
        <p className="profile-page__notice">
          <Info size={18} aria-hidden="true" />
          <span>
            This profile belongs to this browser. Clearing site data removes
            access to your submitted sightings and favorites.
          </span>
        </p>
      </header>
      {/* One grid for the lists, so the space between them is the same
          however many there are, and each is a section of its own. */}
      <div className="profile-page__sections">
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
            <EmptyState icon={<Telescope size={28} strokeWidth={1.6} />}>
              <p>You haven't submitted any sightings from this browser yet.</p>
              <Link className="profile-empty__action" to="/submit">
                Report a sighting
              </Link>
            </EmptyState>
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
            renderActions={(sighting, titleId) => (
              <UnfavoriteButton
                sighting={sighting}
                describedBy={titleId}
                // The button leaves with the sighting, so focus goes to the
                // heading of the list, which stays.
                onRemove={() =>
                  document.getElementById('favorites-heading')?.focus()
                }
              />
            )}
            emptyMessage={
              <EmptyState icon={<Heart size={28} strokeWidth={1.6} />}>
                <p>
                  You haven't saved any favorites yet. Use the Favorite button
                  on a sighting to keep it here.
                </p>
                <Link className="profile-empty__action" to="/">
                  Browse sightings
                </Link>
              </EmptyState>
            }
          />
        )}
      </div>
    </section>
  )
}

export default ProfilePage
