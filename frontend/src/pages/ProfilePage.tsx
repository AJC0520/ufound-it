import { NetworkStatus } from '@apollo/client'
import { useQuery } from '@apollo/client/react'
import { Heart, Info, Pencil, Telescope } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import BackLink from '../components/BackLink'
import DeleteSightingButton from '../components/DeleteSightingButton'
import { UnfavoriteButton } from '../components/FavoriteButton'
import MapCredit from '../components/MapCredit'
import SightingList from '../components/SightingList'
import { localStorageAuthStorage } from '../graphql/auth-link'
import {
  FAVORITES_QUERY,
  PROFILE_PAGE_SIZE,
  PROFILE_QUERY,
} from '../graphql/queries'
import { hasMapPictures } from '../utils/map-tile'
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

/**
 * The "load more" state of one list. `loading` is also true while a page is
 * added, so `loadingMore` tells the two apart and keeps the list from dimming.
 * It remembers which page failed to load, so the message goes away once a
 * retry moves the end cursor on.
 */
function useLoadMore({
  endCursor,
  loading,
  networkStatus,
  fetchMore,
}: {
  endCursor: string | null | undefined
  loading: boolean
  networkStatus: NetworkStatus
  fetchMore: (options: { variables: { after: string } }) => Promise<unknown>
}) {
  const [failedCursor, setFailedCursor] = useState<string | null>(null)
  return {
    loadingMore: networkStatus === NetworkStatus.fetchMore,
    loadMoreFailed: failedCursor !== null && failedCursor === endCursor,
    loadMore: () => {
      if (!endCursor || loading) return
      setFailedCursor(null)
      fetchMore({ variables: { after: endCursor } }).catch(() =>
        setFailedCursor(endCursor),
      )
    },
  }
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
  // The location of a favorite that could not be removed.
  const [unfavoriteFailed, setUnfavoriteFailed] = useState<string | null>(null)
  const hasKey = Boolean(localStorageAuthStorage.getKey())
  const submitted = useQuery(PROFILE_QUERY, {
    variables: { first: PROFILE_PAGE_SIZE },
    skip: !hasKey,
    fetchPolicy: 'network-only',
  })
  const saved = useQuery(FAVORITES_QUERY, {
    variables: { first: PROFILE_PAGE_SIZE },
    skip: !hasKey,
    fetchPolicy: 'network-only',
  })
  const page = hasKey ? submitted.data?.me?.sightings : undefined
  const sightings = page?.edges.map((edge) => edge.node) ?? []
  const submittedMore = useLoadMore({
    endCursor: page?.pageInfo.endCursor,
    loading: submitted.loading,
    networkStatus: submitted.networkStatus,
    fetchMore: submitted.fetchMore,
  })

  const savedPage = hasKey ? saved.data?.me?.favorites : undefined
  // A favorite that is removed leaves the list at once, since its own state
  // in the cache is what is read, and the list from the server is not asked
  // for again. The count follows, and the end cursor stays: it is a position,
  // so the next page is found even if that favorite is the one removed.
  const favorites = (savedPage?.edges ?? [])
    .map((edge) => edge.node)
    .filter((sighting) => sighting.favoritedByMe)
  const removed = (savedPage?.edges.length ?? 0) - favorites.length
  const savedMore = useLoadMore({
    endCursor: savedPage?.pageInfo.endCursor,
    loading: saved.loading,
    networkStatus: saved.networkStatus,
    fetchMore: saved.fetchMore,
  })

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
          showMapCredit={false}
          sightings={sightings}
          totalCount={page?.totalCount ?? 0}
          loading={submitted.loading && !submittedMore.loadingMore}
          error={Boolean(submitted.error)}
          onRetry={createRetry(submitted.refetch)}
          hasNextPage={page?.pageInfo.hasNextPage ?? false}
          loadingMore={submittedMore.loadingMore}
          loadMoreFailed={submittedMore.loadMoreFailed}
          onLoadMore={submittedMore.loadMore}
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
        <SightingList
          heading="Favorites"
          headingId="favorites-heading"
          headingLevel={2}
          showMapCredit={false}
          sightings={favorites}
          totalCount={Math.max((savedPage?.totalCount ?? 0) - removed, 0)}
          loading={saved.loading && !savedMore.loadingMore}
          error={Boolean(saved.error)}
          onRetry={createRetry(saved.refetch)}
          hasNextPage={savedPage?.pageInfo.hasNextPage ?? false}
          loadingMore={savedMore.loadingMore}
          loadMoreFailed={savedMore.loadMoreFailed}
          onLoadMore={savedMore.loadMore}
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
            <EmptyState icon={<Heart size={28} strokeWidth={1.6} />}>
              <p>
                You haven't saved any favorites yet. Use the Favorite button on
                a sighting to keep it here.
              </p>
              <Link className="profile-empty__action" to="/">
                Browse sightings
              </Link>
            </EmptyState>
          }
        />
      </div>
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
      {!submitted.error &&
        !saved.error &&
        hasMapPictures([...sightings, ...favorites]) && <MapCredit />}
    </section>
  )
}

export default ProfilePage
