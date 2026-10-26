import { CombinedGraphQLErrors } from '@apollo/client'
import { useEffect } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import SightingMap from '../components/SightingMap'
import UserSubmittedBadge from '../components/UserSubmittedBadge'
import { useSighting } from '../hooks/use-sighting'
import {
  formatCoordinates,
  formatDate,
  formatDuration,
  formatLocation,
  formatShape,
} from '../utils/format-sighting'
import '../components/SightingList.css'
import './SightingDetailPage.css'

/**
 * The list passes its search string in navigation state so "Back to
 * results" restores the same search. Opened directly (e.g. a shared link),
 * there is no state and the link goes to the unfiltered list.
 */
function getFromSearch(state: unknown): string {
  if (
    typeof state === 'object' &&
    state !== null &&
    'fromSearch' in state &&
    typeof state.fromSearch === 'string'
  ) {
    return state.fromSearch
  }
  return ''
}

function SightingDetailPage() {
  const { id = '' } = useParams()
  const { sighting, loading, error, retry } = useSighting(id)
  const location = useLocation()
  const backTo = { pathname: '/', search: getFromSearch(location.state) }

  let title = 'Sighting not found'
  if (sighting) title = formatLocation(sighting)
  else if (error) title = 'Could not load sighting'
  else if (loading) title = 'Loading sighting…'

  // Route changes keep the list's scroll position, which would open the
  // detail page scrolled past its heading.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [id])

  useEffect(() => {
    const previousTitle = document.title
    document.title = `${title} · UFOund it`
    return () => {
      document.title = previousTitle
    }
  }, [title])

  const backLink = (
    <Link className="sighting-detail__back" to={backTo}>
      <span aria-hidden="true">← </span>Back to results
    </Link>
  )

  return (
    <>
      <p
        className="sighting-detail__announcement"
        aria-live="polite"
        aria-atomic="true"
      >
        {error ? '' : loading ? 'Loading sighting…' : title}
      </p>
      <article className="sighting-detail" aria-busy={loading}>
        {backLink}
        {!sighting ? (
          <>
            <h1>{title}</h1>
            {error ? (
              <div role="alert">
                {CombinedGraphQLErrors.is(error) ? (
                  <p>
                    The server could not load this sighting. Try again later.
                  </p>
                ) : (
                  <>
                    <p>Check your connection and try again.</p>
                    <button
                      type="button"
                      className="sighting-results__button"
                      onClick={retry}
                    >
                      Try again
                    </button>
                  </>
                )}
              </div>
            ) : (
              !loading && <p>There is no sighting with id “{id}”.</p>
            )}
          </>
        ) : (
          <>
            <header className="sighting-detail__header">
              <h1>{title}</h1>
              <div className="sighting-detail__meta">
                <time dateTime={sighting.datetime ?? undefined}>
                  {formatDate(sighting.datetime)}
                </time>
                {sighting.userSubmitted && <UserSubmittedBadge />}
              </div>
            </header>

            <SightingMap
              sighting={sighting}
              interactive
              zoom={11}
              className="sighting-detail__map"
            />

            <dl className="sighting-detail__facts">
              <div>
                <dt>Shape</dt>
                <dd>{formatShape(sighting.shape)}</dd>
              </div>
              <div>
                <dt>Duration</dt>
                <dd>{formatDuration(sighting.durationSeconds)}</dd>
              </div>
              <div>
                <dt>Reported on</dt>
                <dd>
                  {sighting.datePosted ? (
                    <time dateTime={sighting.datePosted}>
                      {formatDate(sighting.datePosted)}
                    </time>
                  ) : (
                    'Unknown'
                  )}
                </dd>
              </div>
              <div>
                <dt>Coordinates</dt>
                <dd>
                  {formatCoordinates(sighting.latitude, sighting.longitude)}
                </dd>
              </div>
            </dl>

            {sighting.comments && (
              <p className="sighting-detail__comments">{sighting.comments}</p>
            )}
          </>
        )}
      </article>
    </>
  )
}

export default SightingDetailPage
