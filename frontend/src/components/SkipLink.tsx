import './SkipLink.css'

interface SkipLinkProps {
  /** id of the element to move focus to, usually <main>. */
  targetId: string
}

/**
 * Lets keyboard users jump past the banner to the page content. Hidden
 * until it receives focus, so it is the first Tab stop on every page.
 */
function SkipLink({ targetId }: SkipLinkProps) {
  return (
    <a
      className="skip-link"
      href={`#${targetId}`}
      onClick={(event) => {
        // The router keeps the route in the URL hash, so following
        // "#main-content" would navigate to a route that does not exist.
        // Moving focus by hand does what the link would do on a normal page.
        event.preventDefault()
        document.getElementById(targetId)?.focus()
      }}
    >
      Skip to content
    </a>
  )
}

export default SkipLink
