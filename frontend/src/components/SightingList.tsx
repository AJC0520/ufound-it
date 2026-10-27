import { lazy, Suspense } from 'react'
import { Link, useLocation } from 'react-router'
import type { UfoSighting } from '../types/ufo-sighting'
import {
  formatDate,
  formatDuration,
  formatLocation,
  formatShape,
} from '../utils/format-sighting'
import UserSubmittedBadge from './UserSubmittedBadge'
import './SightingList.css'

// Leaflet is the largest part of the landing page's JavaScript, so it is
// fetched after the text of the results is already on screen.
const SightingMap = lazy(() => import('./SightingMap'))

interface SightingListProps {
  sightings: UfoSighting[]
  /** Matches across all pages, not just the sightings shown. */
  totalCount: number
  /** The server stopped counting, so there are more than totalCount. */
  totalCountCapped?: boolean
  loading: boolean
  error: boolean
  onRetry: () => void
  hasNextPage: boolean
  loadingMore: boolean
  loadMoreFailed: boolean
  onLoadMore: () => void
}

function SightingList({
  sightings,
  totalCount,
  totalCountCapped = false,
  loading,
  error,
  onRetry,
  hasNextPage,
  loadingMore,
  loadMoreFailed,
  onLoadMore,
}: SightingListProps) {
  const location = useLocation()
  // Nothing to show yet, as opposed to refreshing results already shown.
  const initialLoad = loading && sightings.length === 0

  const count = `${totalCount.toLocaleString('en')}${totalCountCapped ? '+' : ''}`
  const total = `${count} ${totalCount === 1 ? 'result' : 'results'}`
  // One live region for both the count and paging progress, so screen
  // readers hear "Showing 40 of …" after "load more" and nothing twice.
  let summary =
    sightings.length < totalCount || totalCountCapped
      ? `Showing ${sightings.length.toLocaleString('en')} of ${total}`
      : total
  if (error) summary = ''
  else if (initialLoad) summary = 'Loading…'

  return (
    <section className="sighting-results" aria-labelledby="results-heading">
      <div className="sighting-results__header">
        <h1 id="results-heading">Sightings</h1>
        <p aria-live="polite">{summary}</p>
      </div>

      {error ? (
        <div className="sighting-results__message" role="alert">
          <p>Could not load sightings. Check your connection and try again.</p>
          <button
            type="button"
            className="sighting-results__button"
            onClick={onRetry}
          >
            Try again
          </button>
        </div>
      ) : initialLoad ? (
        <p className="sighting-results__message">Loading sightings…</p>
      ) : sightings.length === 0 ? (
        <p className="sighting-results__message">
          No sightings match your search and filters. Try another search or
          adjust or clear your filters.
        </p>
      ) : (
        // aria-busy tells screen readers the list is about to change, and
        // dims it visually while a new search loads.
        <ul className="sighting-list" aria-busy={loading}>
          {sightings.map((sighting) => (
            <li className="sighting-list__item" key={sighting.id}>
              {/* The placeholder has the map's size, so the text doesn't
                  move when the map arrives. */}
              <Suspense
                fallback={
                  <div
                    className="sighting-map sighting-list__map-placeholder"
                    aria-hidden="true"
                  />
                }
              >
                <SightingMap sighting={sighting} />
              </Suspense>
              <article className="sighting-list__content">
                <div className="sighting-list__topline">
                  <div className="sighting-list__heading">
                    <h2>
                      {/* Carries the current search so the detail page can
                          link back to the same results. */}
                      <Link
                        to={`/sightings/${sighting.id}`}
                        state={{ fromSearch: location.search }}
                      >
                        {formatLocation(sighting)}
                      </Link>
                    </h2>
                    {sighting.userSubmitted && <UserSubmittedBadge />}
                  </div>
                  <time dateTime={sighting.datetime ?? undefined}>
                    {formatDate(sighting.datetime)}
                  </time>
                </div>
                <dl className="sighting-list__details">
                  <div>
                    <dt>Shape</dt>
                    <dd>{formatShape(sighting.shape)}</dd>
                  </div>
                  <div>
                    <dt>Duration</dt>
                    <dd>{formatDuration(sighting.durationSeconds)}</dd>
                  </div>
                </dl>
                {sighting.comments && <p>{sighting.comments}</p>}
              </article>
            </li>
          ))}
        </ul>
      )}

      {!error && hasNextPage && (
        <div className="sighting-results__more">
          {loadMoreFailed && <p role="alert">Could not load more sightings.</p>}
          {/* aria-disabled rather than disabled, so keyboard focus stays on
              the button while the next page loads. The hook ignores clicks
              in the meantime. */}
          <button
            type="button"
            className="sighting-results__button"
            aria-disabled={loadingMore}
            onClick={onLoadMore}
          >
            {loadingMore
              ? 'Loading…'
              : loadMoreFailed
                ? 'Try again'
                : 'Load more'}
          </button>
        </div>
      )}
    </section>
  )
}

export default SightingList
