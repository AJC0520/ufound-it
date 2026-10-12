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
