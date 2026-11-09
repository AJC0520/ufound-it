/**
 * The props that tie a control to its FormField: the id, whether it is
 * invalid, and the error message as its description, which is what puts the
 * message "next to" the field for screen readers. `describedBy` adds other
 * elements to the description.
 */
export function fieldProps(id: string, error?: string, describedBy?: string) {
  const ids = [error && `${id}-error`, describedBy].filter(Boolean).join(' ')
  return {
    id,
    'aria-invalid': Boolean(error),
    'aria-describedby': ids || undefined,
  }
}
