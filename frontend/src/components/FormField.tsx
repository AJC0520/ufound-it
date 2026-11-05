import type { ReactNode } from 'react'

interface FormFieldProps {
  /** The id of the control inside. The error gets `${id}-error`. */
  id: string
  label: string
  required?: boolean
  error?: string
  children: ReactNode
}

/** A label, a control and the error message under it. */
export function FormField({
  id,
  label,
  required,
  error,
  children,
}: FormFieldProps) {
  return (
    <div className="submit-sighting__field">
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
      {error && (
        <p className="submit-sighting__error" id={`${id}-error`}>
          {error}
        </p>
      )}
    </div>
  )
}
