import { useLayoutEffect, useRef, useState } from 'react'
import { closestMatch } from '../utils/closest-match'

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
  const searchRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLFieldSetElement>(null)

  // The list opens from the field's left edge. On a phone, where two
  // fields share a row, the right one's list would go past the screen, so
  // it lines up with the field's right edge instead. Measured before the
  // browser paints, so it never shows in the wrong place.
  useLayoutEffect(() => {
    const list = listRef.current
    if (!open || !list) return
    delete list.dataset.align
    const pageWidth = document.documentElement.clientWidth
    if (list.getBoundingClientRect().right > pageWidth) {
      list.dataset.align = 'end'
    }
  }, [open])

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
  // A misspelled name finds nothing, so suggest the closest one. The
  // options are already here, so this needs no request. Of equally close
  // names, the one with the most results wins.
  const suggestion =
    matching.length === 0 && query
      ? closestMatch(
          query,
          [...options]
            .sort((left, right) => right.count - left.count)
            .map((option) => option.label),
        )
      : null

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
          ref={listRef}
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
                ref={searchRef}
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
            {/* Always there, so screen readers hear "No options found" and
                the suggestion as they type. */}
            <div className="search-filters__no-options" aria-live="polite">
              {!loading && matching.length === 0 && (
                <p>
                  {/* With a suggestion, only the question, so it fits on one
                      line in the list. The empty list already shows that
                      nothing matched. */}
                  {suggestion ? (
                    <>
                      Did you mean{' '}
                      {/* It disappears once the search is filled in, so
                          focus goes back to the search box, right above the
                          option. */}
                      <button
                        type="button"
                        className="suggestion-button"
                        onClick={() => {
                          setSearch(suggestion)
                          searchRef.current?.focus()
                        }}
                      >
                        {suggestion}
                      </button>
                      ?
                    </>
                  ) : (
                    'No options found.'
                  )}
                </p>
              )}
            </div>
          </div>
        </fieldset>
      </div>
    </div>
  )
}
