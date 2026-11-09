import { useQuery } from '@apollo/client/react'
import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { FILTER_OPTIONS_QUERY } from '../graphql/queries'
import { createRetry } from '../utils/create-retry'
import { formatCountry } from '../utils/format-sighting'
import { SHAPE_HELP_FILTER } from '../utils/shape-help'
import './SearchFilters.css'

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
function DateInput({ id, value, min, max, onCommit }: DateInputProps) {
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

export interface SearchFiltersValue {
  shape: string[]
  country: string[]
  from: string
  to: string
  /** "south,west,north,east", set from the map. It has no field. */
  area: string
}

type FilterKey = keyof SearchFiltersValue

interface FilterOption {
  value: string
  label: string
  count: number
}

interface SearchFiltersProps {
  filters: SearchFiltersValue
  shapeCounts: { value: string; count: number }[]
  countryCounts: { value: string; count: number }[]
  onChange: (key: FilterKey, value: string | string[]) => void
  onClear: () => void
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

function MultiChoiceFilter({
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
  const selectionLabel = selected.length
    ? `${selected.length} selected`
    : 'All'
  const visibleOptions = options.filter((option) =>
    option.label.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()),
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
        <fieldset
          id={`${id}-options`}
          aria-label={`${label} options`}
          hidden={!open}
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
              <label
                className="search-filters__option"
                key={option.value}
              >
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

export default function SearchFilters({
  filters,
  shapeCounts,
  countryCounts,
  onChange,
  onClear,
}: SearchFiltersProps) {
  const { data, loading, error, refetch } = useQuery(FILTER_OPTIONS_QUERY)
  // Only small screens hide the fields behind the toggle (SearchFilters.css).
  const [open, setOpen] = useState(false)
  const [openFilter, setOpenFilter] = useState<'shape' | 'country' | null>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!openFilter) return
    const activeGroup = document
      .getElementById(`filter-${openFilter}`)
      ?.closest('.search-filters__choice')
    if (!activeGroup) return
    const filterGroup = activeGroup

    function closeOnFocusOutside(event: FocusEvent) {
      if (event.target instanceof Node && !filterGroup.contains(event.target)) {
        setOpenFilter(null)
      }
    }

    document.addEventListener('focusin', closeOnFocusOutside)
    return () => document.removeEventListener('focusin', closeOnFocusOutside)
  }, [openFilter])
  const shapeCountByValue = new Map(
    shapeCounts.map(({ value, count }) => [value, count]),
  )
  const countryCountByValue = new Map(
    countryCounts.map(({ value, count }) => [value, count]),
  )
  const shapes = [...new Set([...(data?.shapes ?? []), ...filters.shape])]
    .map((value) => ({
      value,
      label: value,
      count: shapeCountByValue.get(value) ?? 0,
    }))
    .sort((left, right) => left.label.localeCompare(right.label, 'en'))
  const countries = [
    ...new Set([...(data?.countries ?? []), ...filters.country]),
  ]
    .map((value) => ({
      value,
      label: formatCountry(value),
      count: countryCountByValue.get(value) ?? 0,
    }))
    .sort((left, right) => left.label.localeCompare(right.label, 'en'))
  const chips: { key: FilterKey; value: string; label: string }[] = [
    ...filters.shape.map((value) => ({
      key: 'shape' as const,
      value,
      label: `Shape: ${value}`,
    })),
    ...filters.country.map((value) => ({
      key: 'country' as const,
      value,
      label: `Country: ${formatCountry(value)}`,
    })),
    ...(filters.from
      ? [{ key: 'from' as const, value: filters.from, label: `From: ${filters.from}` }]
      : []),
    ...(filters.to
      ? [{ key: 'to' as const, value: filters.to, label: `To: ${filters.to}` }]
      : []),
    ...(filters.area
      ? [{ key: 'area' as const, value: filters.area, label: 'Map area' }]
      : []),
  ]
  const active = chips

  // The removed chip, or the whole row of them, disappears, so focus moves
  // to the filter's own field instead of being lost. While the fields are
  // hidden on a small screen, it moves to the toggle that shows them.
  // jsdom has no checkVisibility, and it shows every field anyway.
  function focusField(key: FilterKey) {
    // The area has no field of its own, so focus goes to the search.
    const field = document.getElementById(
      key === 'area' ? 'sighting-search' : `filter-${key}`,
    )
    if (field && (field.checkVisibility?.() ?? true)) field.focus()
    else toggleRef.current?.focus()
  }

  function remove(key: FilterKey, value: string) {
    if (key === 'shape' || key === 'country') {
      onChange(key, filters[key].filter((item) => item !== value))
    } else {
      onChange(key, '')
    }
    focusField(key)
  }

  function clear() {
    onClear()
    focusField('shape')
  }

  // The messages are outside the fieldset, so on wide screens the fields
  // can form one bar with the search and the messages go below it.
  return (
    <>
      <button
        ref={toggleRef}
        type="button"
        className="search-filters__toggle"
        aria-expanded={open}
        aria-controls="filter-fields"
        onClick={() => setOpen(!open)}
      >
        Filters
      </button>
      <fieldset
        id="filter-fields"
        className={`search-filters${open ? '' : ' search-filters--collapsed'}`}
        aria-busy={loading}
      >
        <legend>Filters</legend>
        <div className="search-bar search-filters__controls">
          <p id="filter-shape-hint" hidden>
            {SHAPE_HELP_FILTER}
          </p>
          <MultiChoiceFilter
            id="filter-shape"
            label="Shape"
            hintId="filter-shape-hint"
            options={shapes}
            selected={filters.shape}
            open={openFilter === 'shape'}
            onChange={(value) => onChange('shape', value)}
            onOpenChange={(isOpen) =>
              setOpenFilter(isOpen ? 'shape' : null)
            }
          />
          <MultiChoiceFilter
            id="filter-country"
            label="Country"
            options={countries}
            selected={filters.country}
            open={openFilter === 'country'}
            searchable
            onChange={(value) => onChange('country', value)}
            onOpenChange={(isOpen) =>
              setOpenFilter(isOpen ? 'country' : null)
            }
          />
          <div className="search-bar__field">
            <label htmlFor="filter-from">From</label>
            <DateInput
              id="filter-from"
              value={filters.from}
              max={filters.to || undefined}
              onCommit={(value) => onChange('from', value)}
            />
          </div>
          <div className="search-bar__field">
            <label htmlFor="filter-to">To</label>
            <DateInput
              id="filter-to"
              value={filters.to}
              min={filters.from || undefined}
              onCommit={(value) => onChange('to', value)}
            />
          </div>
        </div>
      </fieldset>
      {(loading || error || active.length > 0) && (
        <div className="search-filters__status">
          {loading && <p role="status">Loading filter options...</p>}
          {error && (
            <p role="alert">
              Could not load filter options.{' '}
              <button
                type="button"
                className="sighting-results__button"
                onClick={createRetry(refetch)}
              >
                Retry filter options
              </button>
            </p>
          )}
          {active.length > 0 && (
            <div className="search-filters__active">
              <p id="active-filters-label">Active filters</p>
              <ul aria-labelledby="active-filters-label">
                {active.map(({ key, value, label }) => (
                  <li key={`${key}-${value}`}>
                    <button
                      type="button"
                      className="search-filters__chip"
                      aria-label={`Remove ${label}`}
                      onClick={() => remove(key, value)}
                    >
                      {label}
                      <span aria-hidden="true">×</span>
                    </button>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                className="sighting-results__button"
                onClick={clear}
              >
                Clear filters
              </button>
            </div>
          )}
        </div>
      )}
    </>
  )
}
