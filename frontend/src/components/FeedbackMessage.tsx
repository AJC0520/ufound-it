import { CircleCheck, Trash2, X } from 'lucide-react'
import type { ReactNode } from 'react'
import './FeedbackMessage.css'

/**
 * Says that something the user did has worked, such as saving or deleting a
 * sighting. It has no live region of its own: the page keeps one in place
 * and puts the message in it, since a live region that appears together
 * with its text is not always read out. `removed` is red with a bin, so a
 * deletion does not look like any other change.
 */
function FeedbackMessage({
  children,
  onClose,
  variant = 'success',
}: {
  children: ReactNode
  onClose: () => void
  variant?: 'success' | 'removed'
}) {
  const Icon = variant === 'removed' ? Trash2 : CircleCheck
  return (
    <div className={`feedback-message feedback-message--${variant}`}>
      <Icon className="feedback-message__icon" size={20} aria-hidden="true" />
      <p className="feedback-message__text">{children}</p>
      <button
        type="button"
        className="feedback-message__close"
        onClick={onClose}
        aria-label="Close message"
      >
        <X size={18} aria-hidden="true" />
      </button>
    </div>
  )
}

export default FeedbackMessage
