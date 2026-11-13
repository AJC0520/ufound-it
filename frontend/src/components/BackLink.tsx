import type { ReactNode } from 'react'
import { Link, type To } from 'react-router'
import './BackLink.css'

interface BackLinkProps {
  to: To
  /** Navigation state for the page it goes to. */
  state?: unknown
  children: ReactNode
}

/**
 * The link back to the list at the top of the detail and submit pages, so
 * it has the same shape, spacing and arrow on both. The arrow is hidden from
 * screen readers, which read just the link text.
 */
function BackLink({ to, state, children }: BackLinkProps) {
  return (
    <Link className="back-link" to={to} state={state}>
      <span aria-hidden="true">← </span>
      {children}
    </Link>
  )
}

export default BackLink
