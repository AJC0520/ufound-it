import './LocationUncertainBadge.css'

/**
 * Marks sightings whose city names another country than the stored one,
 * so the list does not show them as if the two agree. Plain text like
 * UserSubmittedBadge, so it does not rely on color.
 */
function LocationUncertainBadge() {
  return <span className="location-uncertain-badge">Location uncertain</span>
}

export default LocationUncertainBadge
