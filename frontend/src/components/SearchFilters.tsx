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
  shape: string
  country: string
  from: string
  to: string
  /** "south,west,north,east", set from the map. It has no field. */
  area: string
}

interface SearchFiltersProps {
  filters: SearchFiltersValue
  onChange: (key: keyof SearchFiltersValue, value: string) => void
  onClear: () => void
}

export default function SearchFilters({
  filters,
  onChange,
  onClear,
}: SearchFiltersProps) {
  const { data, loading, error, refetch } = useQuery(FILTER_OPTIONS_QUERY)
  // Only small screens hide the fields behind the toggle (SearchFilters.css).
  const [open, setOpen] = useState(false)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const shapes = [
    ...new Set([...(data?.shapes ?? []), filters.shape].filter(Boolean)),
  ]
  const countries = [
    ...new Set([...(data?.countries ?? []), filters.country].filter(Boolean)),
  ]
    .map((code) => ({ code, name: formatCountry(code) }))
    .sort((left, right) => left.name.localeCompare(right.name, 'en'))
  const chips: { key: keyof SearchFiltersValue; label: string }[] = [
    {
      key: 'shape',
      label: filters.shape && `Shape: ${filters.shape}`,
    },
    {
      key: 'country',
      label: filters.country && `Country: ${formatCountry(filters.country)}`,
    },
    { key: 'from', label: filters.from && `From: ${filters.from}` },
    { key: 'to', label: filters.to && `To: ${filters.to}` },
    { key: 'area', label: filters.area && 'Map area' },
  ]
  const active = chips.filter((filter) => filter.label)

  // The removed chip, or the whole row of them, disappears, so focus moves
  // to the filter's own field instead of being lost. While the fields are
  // hidden on a small screen, it moves to the toggle that shows them.
  // jsdom has no checkVisibility, and it shows every field anyway.
  function focusField(key: keyof SearchFiltersValue) {
    // The area has no field of its own, so focus goes to the search.
    const field = document.getElementById(
      key === 'area' ? 'sighting-search' : `filter-${key}`,
    )
    if (field && (field.checkVisibility?.() ?? true)) field.focus()
    else toggleRef.current?.focus()
  }

  function remove(key: keyof SearchFiltersValue) {
    onChange(key, '')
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
          <div className="search-bar__field">
            <label htmlFor="filter-shape">Shape</label>
            {/* Read out with the field. The bar has no room to show it, and
                a hidden element can still describe a control. */}
            <p id="filter-shape-hint" hidden>
              {SHAPE_HELP_FILTER}
            </p>
            <select
              id="filter-shape"
              aria-describedby="filter-shape-hint"
              value={filters.shape}
              onChange={(event) => onChange('shape', event.target.value)}
            >
              <option value="">All shapes</option>
              {shapes.map((shape) => (
                <option key={shape} value={shape}>
                  {shape}
                </option>
              ))}
            </select>
          </div>
          <div className="search-bar__field">
            <label htmlFor="filter-country">Country</label>
            <select
              id="filter-country"
              value={filters.country}
              onChange={(event) => onChange('country', event.target.value)}
            >
              <option value="">All countries</option>
              {countries.map(({ code, name }) => (
                <option key={code} value={code}>
                  {name}
                </option>
              ))}
            </select>
          </div>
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
                {active.map(({ key, label }) => (
                  <li key={key}>
                    <button
                      type="button"
                      className="search-filters__chip"
                      aria-label={`Remove ${label}`}
                      onClick={() => remove(key)}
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
