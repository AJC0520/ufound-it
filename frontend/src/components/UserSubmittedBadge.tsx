import './UserSubmittedBadge.css'

/**
 * Tells sightings reported through the app apart from the NUFORC dataset.
 * It is plain text rather than an icon or color alone, so screen readers
 * read it and it still works without color.
 */
function UserSubmittedBadge() {
  return <span className="user-submitted-badge">User submitted</span>
}

export default UserSubmittedBadge
