import { useQuery } from '@apollo/client/react'
import { useEffect, useRef, useState } from 'react'
import {
  FILTER_COUNTS_QUERY,
  FILTER_OPTIONS_QUERY,
  type SightingFilter,
} from '../graphql/queries'
import { createRetry } from '../utils/create-retry'
import { formatCountry, formatDate } from '../utils/format-sighting'
import { SHAPE_HELP_FILTER } from '../utils/shape-help'
import DateInput from './DateInput'
import MultiChoiceFilter from './MultiChoiceFilter'
import './SearchFilters.css'

export interface SearchFiltersValue {
  shape: string[]
  country: string[]
  from: string
  to: string
  /** "south,west,north,east", set from the map. It has no field. */
  area: string
}

type FilterKey = keyof SearchFiltersValue

interface SearchFiltersProps {
  filters: SearchFiltersValue
  /** The list's search and filters, as the API takes them, for the counts. */
  searchArgs: { search?: string; filter?: SightingFilter }
  onChange: (key: FilterKey, value: string | string[]) => void
  onClear: () => void
}

export default function SearchFilters({
  filters,
  searchArgs,
  onChange,
  onClear,
}: SearchFiltersProps) {
  const { data, loading, error, refetch } = useQuery(FILTER_OPTIONS_QUERY)
  // Only small screens hide the fields behind the toggle (SearchFilters.css).
  const [open, setOpen] = useState(false)
  const [openFilter, setOpenFilter] = useState<'shape' | 'country' | null>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)

  // Counting reads every match, so it is the slowest part of a search. The
  // counts are only asked for while a list is open, which most searches
  // never need, and the results never wait for them. While new
  // counts load, the last ones stay, so an open list does not flicker when
  // an option is ticked. Before any have loaded, the options show no
  // numbers.
  const counts = useQuery(FILTER_COUNTS_QUERY, {
    variables: searchArgs,
    skip: openFilter === null,
  })
  const shownCounts = (counts.data ?? counts.previousData)?.sightings
  const shapeCounts = shownCounts?.shapeCounts
  const countryCounts = shownCounts?.countryCounts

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
    (shapeCounts ?? []).map(({ value, count }) => [value, count]),
  )
  const countryCountByValue = new Map(
    (countryCounts ?? []).map(({ value, count }) => [value, count]),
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
      ? [
          {
            key: 'from' as const,
            value: filters.from,
            label: `From: ${formatDate(filters.from)}`,
          },
        ]
      : []),
    ...(filters.to
      ? [
          {
            key: 'to' as const,
            value: filters.to,
            label: `To: ${formatDate(filters.to)}`,
          },
        ]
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
      onChange(
        key,
        filters[key].filter((item) => item !== value),
      )
    } else {
      onChange(key, '')
    }
    focusField(key)
  }

  function clear() {
    onClear()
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
            loading={loading}
            countsLoaded={shapeCounts !== undefined}
            selected={filters.shape}
            open={openFilter === 'shape'}
            onChange={(value) => onChange('shape', value)}
            onOpenChange={(isOpen) => setOpenFilter(isOpen ? 'shape' : null)}
          />
          <MultiChoiceFilter
            id="filter-country"
            label="Country"
            options={countries}
            loading={loading}
            countsLoaded={countryCounts !== undefined}
            selected={filters.country}
            open={openFilter === 'country'}
            searchable
            onChange={(value) => onChange('country', value)}
            onOpenChange={(isOpen) => setOpenFilter(isOpen ? 'country' : null)}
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
      {/* Only for screen readers. A visible line here would appear and then
          disappear, moving the results. Sighted users see that the options
          are loading when they open a list. The status is always there, so
          screen readers notice when its text changes. */}
      <p role="status" className="search-filters__visually-hidden">
        {loading ? 'Loading filter options...' : ''}
      </p>
      {(error || active.length > 0) && (
        <div className="search-filters__status">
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
