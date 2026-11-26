import { useQuery } from '@apollo/client/react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { ON_THIS_DAY_QUERY } from '../graphql/queries'
import { useMediaQuery } from '../hooks/use-media-query'
import { formatLocation } from '../utils/format-sighting'
import './HomeDiscover.css'

// Below this width the results should start close to the top, so "On this
// day" is short cards stacked under each other, without the descriptions.
// The descriptions are on each sighting's page.
const WIDE = '(min-width: 761px)'

function countText(count: number | undefined) {
  // A plain space would collapse and leave the line with no height.
  if (count === undefined) return ' '
  if (count === 0) return 'No sightings on this date yet.'
  return `${count.toLocaleString('en-US')} ${count === 1 ? 'sighting' : 'sightings'} reported on this date.`
}

/**
 * The oldest reports from today's date in other years. Today is the user's
 * own, so it is worked out here. If the request fails nothing is shown, since
 * the page works without it.
 */
function HomeDiscover() {
  const wide = useMediaQuery(WIDE)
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

  return (
    <div className={wide ? 'discover' : 'discover discover--compact'}>
      <div className="discover__heading">
        <h2>On this day, {date}</h2>
        {/* Always there, so the line doesn't appear with a jump. */}
        <p>{countText(data?.onThisDay.count)}</p>
      </div>
      {/* The height is kept while they load, so nothing below jumps. */}
      <ul className="discover__sightings" aria-busy={!data}>
        {/* On phones, empty cards built like the real ones hold their place,
            so the height matches whatever the font size is. Screen readers
            skip them, and hear the list once it is no longer busy. */}
        {!data &&
          !wide &&
          [0, 1, 2].map((index) => (
            <li key={index} className="discover__placeholder" aria-hidden>
              <span className="discover__year">{' '}</span>
              <span className="discover__place">{' '}</span>
            </li>
          ))}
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
            {wide && <p>{sighting.comments}</p>}
          </li>
        ))}
      </ul>
    </div>
  )
}

export default HomeDiscover
