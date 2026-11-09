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
}

function SearchBar({
  query,
  onQueryChange,
  sort,
  onSortChange,
  showSort = true,
}: SearchBarProps) {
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
          id="sighting-search"
          type="search"
          placeholder="City, shape or description"
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
        />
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
