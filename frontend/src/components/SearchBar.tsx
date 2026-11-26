import { X } from 'lucide-react'
import { useRef, type ReactNode } from 'react'
import type { SightingSortOption } from '../types/ufo-sighting'
import './SearchBar.css'

const sortOptions: { value: SightingSortOption; label: string }[] = [
  { value: 'date-desc', label: 'Newest first' },
  { value: 'date-asc', label: 'Oldest first' },
  { value: 'posted-desc', label: 'Recently submitted' },
  { value: 'city-asc', label: 'City (A–Z)' },
  { value: 'shape-asc', label: 'Shape (A–Z)' },
]

interface SearchBarProps {
  query: string
  onQueryChange: (query: string) => void
  sort: SightingSortOption
  onSortChange: (sort: SightingSortOption) => void
  /** Sorting only applies to the list, so the map hides it. */
  showSort?: boolean
  /** A "Did you mean …?" for the search. It goes right under the search
      box, also on phones, where the sort wraps below the box. */
  suggestion?: ReactNode
}

function SearchBar({
  query,
  onQueryChange,
  sort,
  onSortChange,
  showSort = true,
  suggestion,
}: SearchBarProps) {
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    // Results update as the user types, so submitting must not reload the page.
    <form
      role="search"
      className="search-bar"
      onSubmit={(event) => event.preventDefault()}
    >
      <div className="search-bar__field search-bar__field--grow">
        <label htmlFor="sighting-search">Search sightings</label>
        <input
          ref={inputRef}
          id="sighting-search"
          type="search"
          placeholder="City, shape or description"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
        />
        {/* Replaces the browser's own ×, which Tab skips. Focus goes back
            to the field, since the button goes away with the text. */}
        {query && (
          <button
            type="button"
            className="search-bar__clear"
            aria-label="Clear search"
            onClick={() => {
              onQueryChange('')
              inputRef.current?.focus()
            }}
          >
            <X aria-hidden="true" size={18} />
          </button>
        )}
      </div>
      {/* Always there, so screen readers hear the suggestion when it comes. */}
      <div className="search-bar__suggestion" aria-live="polite">
        {suggestion}
      </div>
      {showSort && (
        <div className="search-bar__field">
          <label htmlFor="sighting-sort">Sort by</label>
          <select
            id="sighting-sort"
            value={sort}
            onChange={(event) =>
              onSortChange(event.target.value as SightingSortOption)
            }
          >
            {sortOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>
      )}
    </form>
  )
}

export default SearchBar
