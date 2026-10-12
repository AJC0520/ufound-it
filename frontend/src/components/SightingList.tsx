import { lazy, Suspense } from 'react'
import { Link, useLocation } from 'react-router'
import type { UfoSighting } from '../types/ufo-sighting'
import {
  formatDate,
  formatDuration,
  formatLocation,
} from '../utils/format-sighting'
import './SightingList.css'

// Leaflet is the largest part of the landing page's JavaScript, so it is
// fetched after the text of the results is already on screen.
const SightingMap = lazy(() => import('./SightingMap'))

interface SightingListProps {
  sightings: UfoSighting[]
}

function SightingList({ sightings }: SightingListProps) {
  const location = useLocation()

  return (
    <section className="sighting-results" aria-labelledby="results-heading">
      <div className="sighting-results__header">
        <h1 id="results-heading">Sightings</h1>
        <p aria-live="polite">
          {sightings.length} {sightings.length === 1 ? 'result' : 'results'}
        </p>
      </div>

      {sightings.length === 0 ? (
        <p className="sighting-results__empty">
          No sightings match your search. Try another city, shape or
          description.
        </p>
      ) : (
        <ul className="sighting-list">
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
                  <time dateTime={sighting.datetime}>
                    {formatDate(sighting.datetime)}
                  </time>
                </div>
                <dl className="sighting-list__details">
                  <div>
                    <dt>Shape</dt>
                    <dd>{sighting.shape}</dd>
                  </div>
                  <div>
                    <dt>Duration</dt>
                    <dd>{formatDuration(sighting.durationSeconds)}</dd>
                  </div>
                </dl>
                <p>{sighting.comments}</p>
              </article>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export default SightingList
