import { useEffect, useRef, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router'
import type { UfoSighting } from '../types/ufo-sighting'
import {
  formatDate,
  formatDuration,
  formatLocation,
  formatShape,
} from '../utils/format-sighting'
import { prefersLessData } from '../utils/map-tile'
import LocationUncertainBadge from './LocationUncertainBadge'
import MapThumbnail from './MapThumbnail'
import UserSubmittedBadge from './UserSubmittedBadge'
import './SightingList.css'

interface SightingListProps {
  heading?: string
  headingLevel?: 1 | 2
  /**
   * The id of the heading. Pages with more than one list give each its own,
   * since an id may only be used once. The search page's focus handling
   * looks for the default.
   */
  headingId?: string
  emptyMessage?: ReactNode
  /**
   * Buttons and links for one sighting. `titleId` is the id of its title, so
   * a button called just "Favorite" can be described by which sighting it is.
   */
  renderActions?: (sighting: UfoSighting, titleId: string) => ReactNode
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

function DateValue({ date }: { date: string | null }) {
  if (!date) return 'Unknown'
  return <time dateTime={date}>{formatDate(date)}</time>
}

function SightingList({
  heading = 'Sightings',
  headingLevel = 1,
  headingId = 'results-heading',
  emptyMessage = 'No sightings match your search and filters. Try another search or adjust or clear your filters.',
  renderActions,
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
  const ResultsHeading = headingLevel === 2 ? 'h2' : 'h1'
  const SightingHeading = headingLevel === 2 ? 'h3' : 'h2'
  const location = useLocation()
  const listRef = useRef<HTMLUListElement>(null)
  // Index of the first sighting a pending "load more" will add.
  const firstNewIndex = useRef<number | null>(null)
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

  // Moves focus to the first new result once the next page arrives, so
  // keyboard users continue where the new results start. On the last page
  // the button is removed, which would otherwise drop focus to the body.
  useEffect(() => {
    const index = firstNewIndex.current
    if (index === null || sightings.length <= index) return
    firstNewIndex.current = null
    listRef.current
      ?.querySelectorAll<HTMLAnchorElement>('.sighting-list__topline a')
      [index]?.focus()
  }, [sightings.length])

  return (
    <section className="sighting-results" aria-labelledby={headingId}>
      <div className="sighting-results__header">
        {/* Focusable, so the page can move focus here after the map opens the
            list. */}
        <ResultsHeading id={headingId} tabIndex={-1}>
          {heading}
        </ResultsHeading>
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
        <div className="sighting-results__message">{emptyMessage}</div>
      ) : (
        // aria-busy tells screen readers the list is about to change, and
        // dims it visually while a new search loads.
        <ul className="sighting-list" aria-busy={loading} ref={listRef}>
          {sightings.map((sighting) => (
            <li className="sighting-list__item" key={sighting.id}>
              <MapThumbnail sighting={sighting} />
              <article className="sighting-list__content">
                <div className="sighting-list__topline">
                  <div className="sighting-list__heading">
                    <SightingHeading id={`${headingId}-title-${sighting.id}`}>
                      {/* Carries the current search so the detail page can
                          link back to the same results. */}
                      <Link
                        to={`/sightings/${sighting.id}`}
                        state={{ fromSearch: location.search }}
                      >
                        {formatLocation(sighting)}
                      </Link>
                    </SightingHeading>
                    {sighting.userSubmitted && <UserSubmittedBadge />}
                    {sighting.locationUncertain && <LocationUncertainBadge />}
                  </div>
                </div>
                <dl className="sighting-list__details">
                  <div>
                    <dt>Sighted</dt>
                    <dd>
                      <DateValue date={sighting.datetime} />
                    </dd>
                  </div>
                  {/* Shown so the "Recently submitted" sort has a visible
                      date to follow. */}
                  <div>
                    <dt>Reported on</dt>
                    <dd>
                      <DateValue date={sighting.datePosted} />
                    </dd>
                  </div>
                  <div className="sighting-list__shape">
                    <dt>Shape</dt>
                    <dd>{formatShape(sighting.shape)}</dd>
                  </div>
                  <div>
                    <dt>Duration</dt>
                    <dd>{formatDuration(sighting.durationSeconds)}</dd>
                  </div>
                </dl>
                {sighting.comments && <p>{sighting.comments}</p>}
                {renderActions && (
                  <div className="sighting-list__actions">
                    {renderActions(
                      sighting,
                      `${headingId}-title-${sighting.id}`,
                    )}
                  </div>
                )}
              </article>
            </li>
          ))}
        </ul>
      )}

      {/* The thumbnails are OpenStreetMap tiles, which must be credited. Only
          shown where a thumbnail is (not for users who want less data). */}
      {!error &&
        !prefersLessData() &&
        sightings.some((sighting) => sighting.latitude !== null) && (
          <p className="sighting-results__credit">
            Map pictures ©{' '}
            <a href="https://www.openstreetmap.org/copyright">
              OpenStreetMap contributors
            </a>
          </p>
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
            onClick={() => {
              firstNewIndex.current = sightings.length
              onLoadMore()
            }}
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
