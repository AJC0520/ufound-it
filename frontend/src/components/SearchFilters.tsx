import { useQuery } from '@apollo/client/react'
import { useRef, useState } from 'react'
import { FILTER_OPTIONS_QUERY } from '../graphql/queries'
import { createRetry } from '../utils/create-retry'
import { formatCountry } from '../utils/format-sighting'
import './SearchFilters.css'

export interface SearchFiltersValue {
  shape: string
  country: string
  from: string
  to: string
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
  ]
  const active = chips.filter((filter) => filter.label)

  // The removed chip, or the whole row of them, disappears, so focus moves
  // to the filter's own field instead of being lost. While the fields are
  // hidden on a small screen, it moves to the toggle that shows them.
  // jsdom has no checkVisibility, and it shows every field anyway.
  function focusField(key: keyof SearchFiltersValue) {
    const field = document.getElementById(`filter-${key}`)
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
            <select
              id="filter-shape"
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
            <input
              id="filter-from"
              type="date"
              value={filters.from}
              max={filters.to || undefined}
              onChange={(event) => onChange('from', event.target.value)}
            />
          </div>
          <div className="search-bar__field">
            <label htmlFor="filter-to">To</label>
            <input
              id="filter-to"
              type="date"
              value={filters.to}
              min={filters.from || undefined}
              onChange={(event) => onChange('to', event.target.value)}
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
