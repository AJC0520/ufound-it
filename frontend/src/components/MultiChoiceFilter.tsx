import { useRef, useState } from 'react'

// Styled by SearchFilters.css, which the only user of this component loads.

interface FilterOption {
  value: string
  label: string
  count: number
}

interface MultiChoiceFilterProps {
  id: string
  label: string
  options: FilterOption[]
  selected: string[]
  open: boolean
  searchable?: boolean
  hintId?: string
  onChange: (selected: string[]) => void
  onOpenChange: (open: boolean) => void
}

export default function MultiChoiceFilter({
  id,
  label,
  options,
  selected,
  open,
  searchable = false,
  hintId,
  onChange,
  onOpenChange,
}: MultiChoiceFilterProps) {
  const [search, setSearch] = useState('')
  const triggerRef = useRef<HTMLButtonElement>(null)
  const selectionLabel = selected.length ? `${selected.length} selected` : 'All'
  const visibleOptions = options.filter((option) =>
    option.label
      .toLocaleLowerCase()
      .includes(search.trim().toLocaleLowerCase()),
  )

  function toggle(value: string) {
    onChange(
      selected.includes(value)
        ? selected.filter((item) => item !== value)
        : [...selected, value],
    )
  }

  return (
    <div
      className="search-bar__field search-filters__choice"
      role="group"
      aria-labelledby={`${id}-label`}
    >
      <span id={`${id}-label`} className="search-filters__choice-label">
        {label}
      </span>
      <div className="search-filters__multi-select">
        <button
          ref={triggerRef}
          type="button"
          id={id}
          aria-expanded={open}
          aria-controls={`${id}-options`}
          aria-describedby={hintId}
          onClick={() => onOpenChange(!open)}
        >
          <span>{`${label} ${selectionLabel}`}</span>
        </button>
        {/* Focusable, but not a tab stop. Clicking an option's name, which
            can't take focus itself, would otherwise move focus to the page's
            main element, outside the filter. The filter closes when focus
            leaves it (SearchFilters.tsx), before the click selects anything. */}
        <fieldset
          id={`${id}-options`}
          aria-label={`${label} options`}
          hidden={!open}
          tabIndex={-1}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              onOpenChange(false)
              triggerRef.current?.focus()
            }
          }}
        >
          <legend className="search-filters__visually-hidden">
            Select {label.toLocaleLowerCase()}
          </legend>
          {searchable && (
            <label className="search-filters__option-search">
              Find {label.toLocaleLowerCase()}
              <input
                type="text"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
          )}
          <div className="search-filters__options">
            {visibleOptions.map((option) => (
              <label className="search-filters__option" key={option.value}>
                <input
                  type="checkbox"
                  checked={selected.includes(option.value)}
                  onChange={() => toggle(option.value)}
                />
                <span>
                  {option.label} ({option.count.toLocaleString()})
                </span>
              </label>
            ))}
            {visibleOptions.length === 0 && <p>No options found.</p>}
          </div>
        </fieldset>
      </div>
    </div>
  )
}
