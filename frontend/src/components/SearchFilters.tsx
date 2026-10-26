import { useQuery } from '@apollo/client/react'
import { FILTER_OPTIONS_QUERY } from '../graphql/queries'
import { createRetry } from '../utils/create-retry'
import './SearchFilters.css'

const countryNames = new Intl.DisplayNames(['en'], { type: 'region' })

function countryName(code: string) {
  try {
    return countryNames.of(code.toUpperCase()) ?? code
  } catch {
    return code
  }
}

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
  const shapes = [
    ...new Set([...(data?.shapes ?? []), filters.shape].filter(Boolean)),
  ]
  const countries = [
    ...new Set([...(data?.countries ?? []), filters.country].filter(Boolean)),
  ]
    .map((code) => ({ code, name: countryName(code) }))
    .sort((left, right) => left.name.localeCompare(right.name, 'en'))
  const active = [
    filters.shape && `Shape: ${filters.shape}`,
    filters.country && `Country: ${countryName(filters.country)}`,
    filters.from && `From: ${filters.from}`,
    filters.to && `To: ${filters.to}`,
  ].filter(Boolean)

  return (
    <fieldset className="search-filters" aria-busy={loading}>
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
          <p aria-live="polite">Active filters: {active.join('; ')}</p>
          <button
            type="button"
            className="sighting-results__button"
            onClick={onClear}
          >
            Clear filters
          </button>
        </div>
      )}
    </fieldset>
  )
}
