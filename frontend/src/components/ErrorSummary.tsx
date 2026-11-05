import type { MouseEvent } from 'react'
import { fieldLabels, type FormErrors } from '../utils/sighting-form'

interface ErrorSummaryProps {
  errors: FormErrors
}

/**
 * Lists every invalid field with its error, each a link that moves focus to
 * the field. Placed by the submit button, where the user just clicked, while
 * focus goes to the first invalid field.
 */
function ErrorSummary({ errors }: ErrorSummaryProps) {
  const items = fieldLabels.filter(([field]) => errors[field])
  if (items.length === 0) return null

  // The links hold a hash, which the router would take for a page.
  function focusField(event: MouseEvent<HTMLAnchorElement>, id: string) {
    event.preventDefault()
    document.getElementById(id)?.focus()
  }

  return (
    <div className="submit-sighting__error-summary">
      <p className="submit-sighting__summary" role="alert">
        Please correct the highlighted fields.
      </p>
      <ul>
        {items.map(([field, label]) => (
          <li key={field}>
            <a
              href={`#sighting-${field}`}
              onClick={(event) => focusField(event, `sighting-${field}`)}
            >
              {label}: {errors[field]}
            </a>
          </li>
        ))}
      </ul>
    </div>
  )
}

export default ErrorSummary
