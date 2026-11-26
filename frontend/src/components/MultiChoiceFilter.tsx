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
  /** Counts are left out until the first search has loaded them. */
  options: FilterOption[]
  /** The options themselves are still loading. */
  loading?: boolean
  countsLoaded: boolean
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
  loading = false,
  countsLoaded,
  selected,
  open,
  searchable = false,
  hintId,
  onChange,
  onOpenChange,
}: MultiChoiceFilterProps) {
  const [search, setSearch] = useState('')
  const triggerRef = useRef<HTMLButtonElement>(null)
  // What was selected when the list opened. Those options go first, and
  // stay where they are until it closes, so an option doesn't jump away
  // from the pointer or keyboard focus when it is (un)ticked.
  const [pinned, setPinned] = useState<string[]>(selected)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setPinned(selected)
  }
  const selectionLabel = selected.length ? `${selected.length} selected` : 'All'
  const query = search.trim().toLocaleLowerCase()
  const matching = options
    .filter((option) => option.label.toLocaleLowerCase().includes(query))
    .sort(
      (left, right) =>
        Number(pinned.includes(right.value)) -
        Number(pinned.includes(left.value)),
    )
  // Options with no results, given the other filters, go below the rest,
  // since ticking them adds nothing. They stay tickable rather than
  // disabled, so they can still be found and read with the keyboard.
  const isEmpty = (option: FilterOption) => countsLoaded && option.count === 0
  const withResults = matching.filter(
    (option) => !isEmpty(option) || pinned.includes(option.value),
  )
  const withoutResults = matching.filter(
    (option) => isEmpty(option) && !pinned.includes(option.value),
  )

  function toggle(value: string) {
    onChange(
      selected.includes(value)
        ? selected.filter((item) => item !== value)
        : [...selected, value],
    )
  }

  function renderOption(option: FilterOption) {
    return (
      <label
        className={`search-filters__option${isEmpty(option) ? ' search-filters__option--empty' : ''}`}
        key={option.value}
      >
        <input
          type="checkbox"
          checked={selected.includes(option.value)}
          onChange={() => toggle(option.value)}
        />
        <span>
          {option.label}
          {/* A count of 0 before the counts have loaded would say wrongly
              that the option finds nothing. */}
          {countsLoaded && ` (${option.count.toLocaleString()})`}
        </span>
      </label>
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
          // The visible label above already names the filter, so the button
          // only shows the selection, but screen readers still hear both.
          aria-labelledby={`${id}-label ${id}-value`}
          aria-describedby={hintId}
          onClick={() => onOpenChange(!open)}
        >
          <span id={`${id}-value`}>{selectionLabel}</span>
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
            {withResults.map(renderOption)}
            {withoutResults.length > 0 && (
              <div
                className="search-filters__options-empty"
                role="group"
                aria-labelledby={`${id}-empty-label`}
              >
                <p id={`${id}-empty-label`}>
                  No results with your other filters
                </p>
                {withoutResults.map(renderOption)}
              </div>
            )}
            {loading && <p>Loading options...</p>}
            {!loading && matching.length === 0 && <p>No options found.</p>}
          </div>
        </fieldset>
      </div>
    </div>
  )
}
