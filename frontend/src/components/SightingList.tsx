import { Link, useLocation } from 'react-router'
import type { UfoSighting } from '../types/ufo-sighting'
import {
  formatDate,
  formatDuration,
  formatLocation,
  formatShape,
} from '../utils/format-sighting'
import SightingMap from './SightingMap'
import './SightingList.css'

interface SightingListProps {
  sightings: UfoSighting[]
  /** Matches across all pages, not just the sightings shown. */
  totalCount: number
  loading: boolean
  error: boolean
  onRetry: () => void
}

function SightingList({
  sightings,
  totalCount,
  loading,
  error,
  onRetry,
}: SightingListProps) {
  const location = useLocation()
  // Nothing to show yet, as opposed to refreshing results already shown.
  const initialLoad = loading && sightings.length === 0

  let summary = `${totalCount.toLocaleString('en')} ${totalCount === 1 ? 'result' : 'results'}`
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
            className="sighting-results__retry"
            onClick={onRetry}
          >
            Try again
          </button>
        </div>
      ) : initialLoad ? (
        <p className="sighting-results__message">Loading sightings…</p>
      ) : sightings.length === 0 ? (
        <p className="sighting-results__message">
          No sightings match your search. Try another city, shape or
          description.
        </p>
      ) : (
        // aria-busy tells screen readers the list is about to change, and
        // dims it visually while a new search loads.
        <ul className="sighting-list" aria-busy={loading}>
          {sightings.map((sighting) => (
            <li className="sighting-list__item" key={sighting.id}>
              <SightingMap sighting={sighting} />
              <article className="sighting-list__content">
                <div className="sighting-list__topline">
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
    </section>
  )
}

export default SightingList
