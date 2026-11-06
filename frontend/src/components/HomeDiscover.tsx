import { useQuery } from '@apollo/client/react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { ON_THIS_DAY_QUERY } from '../graphql/queries'
import { useMediaQuery } from '../hooks/use-media-query'
import { formatLocation } from '../utils/format-sighting'
import './HomeDiscover.css'

// Where "On this day" is shown. Below it the home page is kept short so the
// results start on the first screen, and the sightings are not asked for at all.
const SHOWN = '(min-width: 761px)'

/**
 * The oldest reports from today's date in other years. Today is the user's
 * own, so it is worked out here. If the request fails nothing is shown, since
 * the page works without it.
 */
function OnThisDay() {
  const [today] = useState(() => new Date())
  const { search } = useLocation()
  const { data, error } = useQuery(ON_THIS_DAY_QUERY, {
    variables: { month: today.getMonth() + 1, day: today.getDate() },
  })
  if (error) return null

  const date = today.toLocaleDateString('en', {
    month: 'long',
    day: 'numeric',
  })
  const count = data?.onThisDay.count

  return (
    <div>
      <div className="discover__heading">
        <h2>On this day, {date}</h2>
        {/* Always there, so the line doesn't appear with a jump. */}
        <p>
          {count === undefined
            ? ' '
            : count === 0
              ? 'No sightings on this date yet.'
              : `${count.toLocaleString('en-US')} ${count === 1 ? 'sighting' : 'sightings'} reported on this date.`}
        </p>
      </div>
      {/* The height is kept while they load, so nothing below jumps. */}
      <ul className="discover__sightings">
        {data?.onThisDay.sightings.map((sighting) => (
          <li key={sighting.id}>
            <span className="discover__year">
              {sighting.datetime?.slice(0, 4)}
            </span>
            <h3>
              <Link
                to={`/sightings/${sighting.id}`}
                state={{ fromSearch: search }}
              >
                {formatLocation(sighting)}
              </Link>
            </h3>
            <p>{sighting.comments}</p>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** What the hero offers to explore, under the welcome. */
function HomeDiscover() {
  const shown = useMediaQuery(SHOWN)

  return shown ? <OnThisDay /> : null
}

export default HomeDiscover
