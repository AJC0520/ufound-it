import type { ReactNode } from 'react'

interface FormFieldProps {
  /** The id of the control inside. The error gets `${id}-error`. */
  id: string
  label: string
  required?: boolean
  error?: string
  /** Short help under the control. It gets `${id}-hint`, for aria-describedby. */
  hint?: string
  className?: string
  children: ReactNode
}

/** A label, a control and the error message under it. */
export function FormField({
  id,
  label,
  required,
  error,
  hint,
  className,
  children,
}: FormFieldProps) {
  return (
    <div
      className={`submit-sighting__field${className ? ` ${className}` : ''}`}
    >
      <label htmlFor={id}>
        {label}
        {required && (
          <>
            {' '}
            <span aria-hidden="true">*</span>
          </>
        )}
      </label>
      {children}
      {hint && (
        <p className="submit-sighting__hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
      {error && (
        <p className="submit-sighting__error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  )
}
