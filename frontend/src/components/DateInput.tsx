import { useEffect, useRef, type ChangeEvent } from 'react'

interface DateInputProps {
  id: string
  value: string
  min?: string
  max?: string
  onCommit: (value: string) => void
}

/**
 * A date field that tolerates typing. While the user types, the browser
 * reports "" for an incomplete date and a valid date for a year like
 * "0002". Feeding either back into a controlled input wipes or rewrites
 * what is being typed, so the input is uncontrolled and only complete dates
 * (four-digit year) or a real clear reach the URL state.
 */
export default function DateInput({
  id,
  value,
  min,
  max,
  onCommit,
}: DateInputProps) {
  const ref = useRef<HTMLInputElement>(null)

  // Keeps the field in step with changes made elsewhere, such as removing
  // the filter chip, without touching it while the user is mid-edit.
  useEffect(() => {
    const input = ref.current
    if (input && input.value !== value && !input.validity.badInput) {
      input.value = value
    }
  }, [value])

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const { value: next, validity } = event.currentTarget
    if (next === '') {
      if (!validity.badInput) onCommit('')
      return
    }
    if (Number(next.slice(0, 4)) >= 1000) onCommit(next)
  }

  return (
    <input
      ref={ref}
      id={id}
      type="date"
      defaultValue={value}
      min={min}
      max={max}
      onChange={handleChange}
    />
  )
}
