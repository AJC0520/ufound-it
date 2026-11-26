import { CombinedGraphQLErrors } from '@apollo/client'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { Pencil } from 'lucide-react'
import { FavoriteButton } from '../components/FavoriteButton'
import BackLink from '../components/BackLink'
import DeleteSightingButton from '../components/DeleteSightingButton'
import FeedbackMessage from '../components/FeedbackMessage'
import LocationUncertainBadge from '../components/LocationUncertainBadge'
import SightingMap from '../components/SightingMap'
import UserSubmittedBadge from '../components/UserSubmittedBadge'
import { useDocumentTitle } from '../hooks/use-document-title'
import { RETURN_STATE } from '../hooks/use-search-page-memory'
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

/** Whether the report form sent the user here after saving a new report. */
function wasJustAdded(state: unknown): boolean {
  return (
    typeof state === 'object' &&
    state !== null &&
    'sightingAdded' in state &&
    state.sightingAdded === true
  )
}

function SightingDetailPage() {
  const navigate = useNavigate()
  const { id = '' } = useParams()
  const { sighting, loading, error, retry } = useSighting(id)
  const location = useLocation()
  const backTo = { pathname: '/', search: getFromSearch(location.state) }

  const [added, setAdded] = useState(() => wasJustAdded(location.state))
  const headingRef = useRef<HTMLHeadingElement>(null)
  // Focus moves to the heading once the sighting is shown, and the message
  // describes the heading, so screen readers read both on arrival.
  const focusWhenShown = useRef(added)
  useEffect(() => {
    if (!focusWhenShown.current || !sighting) return
    focusWhenShown.current = false
    headingRef.current?.focus()
  }, [sighting])
  // Forget the message, so a reload or Back does not show it again. Any
  // other state, like the search to go back to, is kept.
  useEffect(() => {
    if (!wasJustAdded(location.state)) return
    const rest: Record<string, unknown> = { ...location.state }
    delete rest.sightingAdded
    navigate(
      { pathname: location.pathname, search: location.search },
      { replace: true, state: Object.keys(rest).length ? rest : null },
    )
  }, [location.state, location.pathname, location.search, navigate])

  let title = 'Sighting not found'
  if (sighting) title = formatLocation(sighting)
  else if (error) title = 'Could not load sighting'
  else if (loading) title = 'Loading sighting…'

  // Route changes keep the list's scroll position, which would open the
  // detail page scrolled past its heading.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [id])

  useDocumentTitle(title)

  // Only a return if the user came from the results. From a shared link the
  // list is new to them, so it starts at the top.
  const cameFromResults =
    typeof location.state === 'object' &&
    location.state !== null &&
    'fromSearch' in location.state
  const backLink = (
    <BackLink to={backTo} state={cameFromResults ? RETURN_STATE : undefined}>
      Back to results
    </BackLink>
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
        <div id="sighting-feedback" role="status">
          {added && (
            <FeedbackMessage
              onClose={() => {
                setAdded(false)
                // The close button leaves with the message.
                headingRef.current?.focus()
              }}
            >
              Your sighting was added.
            </FeedbackMessage>
          )}
        </div>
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
            {/* Text on the left and the map on the right on wide screens,
                so all of one sighting fits in view. Stacked on phones. */}
            <div className="sighting-detail__layout">
              <div className="sighting-detail__text">
                <header className="sighting-detail__header">
                  <h1
                    ref={headingRef}
                    tabIndex={-1}
                    aria-describedby={added ? 'sighting-feedback' : undefined}
                  >
                    {title}
                  </h1>
                  <div className="sighting-detail__meta">
                    <time dateTime={sighting.datetime ?? undefined}>
                      {formatDate(sighting.datetime)}
                    </time>
                    {sighting.userSubmitted && <UserSubmittedBadge />}
                    {sighting.locationUncertain && <LocationUncertainBadge />}
                  </div>
                  {sighting.locationUncertain && (
                    <p className="sighting-detail__caution">
                      The place name and the country disagree, so the country
                      and the position on the map may be wrong.
                    </p>
                  )}
                  <div className="sighting-detail__actions">
                    <FavoriteButton sighting={sighting} />
                    {sighting.ownedByMe && (
                      <>
                        <Link
                          className="sighting-edit"
                          to={`/sightings/${sighting.id}/edit`}
                          aria-label="Edit sighting"
                        >
                          <Pencil size={16} aria-hidden="true" /> Edit
                        </Link>
                        <DeleteSightingButton
                          sighting={sighting}
                          onDeleted={() => {
                            navigate('/profile', {
                              replace: true,
                              state: { sightingDeleted: true },
                            })
                          }}
                        />
                      </>
                    )}
                  </div>
                </header>

                {sighting.comments && (
                  <section
                    className="sighting-detail__report"
                    aria-labelledby="witness-report"
                  >
                    <h2 id="witness-report">Witness report</h2>
                    <p>{sighting.comments}</p>
                  </section>
                )}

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
              </div>

              <SightingMap
                sighting={sighting}
                interactive
                zoom={11}
                className="sighting-detail__map"
              />
            </div>
          </>
        )}
      </article>
    </>
  )
}

export default SightingDetailPage
