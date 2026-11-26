import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { usePlaceSearch } from '../hooks/use-place-search'
import type { PlaceResult } from '../utils/place-search'

interface PlaceSearchProps {
  onSelect: (result: PlaceResult) => void
}

/**
 * Finds a place by name, as a keyboard alternative to clicking the map. It
 * follows the ARIA combobox pattern: focus stays in the input while the
 * arrow keys move through the results, and Enter chooses one. Enter without
 * a highlighted result, or the button, starts the search. It searches only
 * on request, since Nominatim does not allow searching on every keystroke.
 */
function PlaceSearch({ onSelect }: PlaceSearchProps) {
  const id = useId()
  const listId = `${id}-results`
  const hintId = `${id}-hint`
  const [query, setQuery] = useState('')
  const [chosen, setChosen] = useState<string>()
  const inputRef = useRef<HTMLInputElement>(null)
  const {
    status,
    results,
    suggestion,
    activeIndex,
    search,
    moveActive,
    close,
  } = usePlaceSearch()
  const open = status === 'done' && results.length > 0

  function choose(result: PlaceResult) {
    onSelect(result)
    setChosen(result.name)
    close()
  }

  function startSearch(text = query) {
    setChosen(undefined)
    void search(text)
  }

  // The button goes away once the new search starts, so focus goes back
  // to the field, where the arrow keys reach the results.
  function searchSuggestion(corrected: string) {
    setQuery(corrected)
    startSearch(corrected)
    inputRef.current?.focus()
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (!open) return
      event.preventDefault()
      moveActive(event.key === 'ArrowDown' ? 1 : -1)
    } else if (event.key === 'Enter') {
      // The input is inside the report form, which Enter would submit.
      event.preventDefault()
      if (open && activeIndex >= 0) choose(results[activeIndex])
      else startSearch()
    } else if (event.key === 'Escape' && (open || status === 'loading')) {
      event.preventDefault()
      close()
    }
  }

  // Read out by screen readers when it changes, so it is always rendered.
  let message = ''
  if (status === 'loading') message = 'Searching…'
  else if (status === 'failed') {
    message = "Couldn't search for places. Try again, or click the map."
  } else if (status === 'done' && results.length === 0 && !suggestion) {
    message = 'No places found. Try another name, or click the map.'
  } else if (open) {
    message = `${results.length} ${results.length === 1 ? 'place' : 'places'} found.`
  } else if (chosen) {
    message = `Location set to ${chosen}.`
  }

  return (
    <div className="submit-sighting__field place-search">
      <label htmlFor={`${id}-input`}>Search for a place</label>
      <div className="place-search__row">
        <input
          ref={inputRef}
          id={`${id}-input`}
          type="text"
          role="combobox"
          autoComplete="off"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-autocomplete="none"
          aria-activedescendant={
            open && activeIndex >= 0
              ? `${listId}-option-${activeIndex}`
              : undefined
          }
          aria-describedby={open ? undefined : hintId}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={handleKeyDown}
        />
        <button type="button" onClick={() => startSearch()}>
          Search
        </button>
      </div>
      {/* Gone once there are results, which have their own instructions. */}
      {!open && (
        <p className="submit-sighting__hint" id={hintId}>
          For example &quot;Trondheim&quot;. Press Enter to search.
        </p>
      )}
      {open && (
        <ul
          className="place-search__results"
          id={listId}
          role="listbox"
          aria-label="Places found"
        >
          {results.map((result, index) => (
            <li
              key={result.id}
              id={`${listId}-option-${index}`}
              role="option"
              aria-selected={index === activeIndex}
              // Keeps focus in the input, so typing and the arrow keys
              // still work after a click.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(result)}
            >
              {result.name}
            </li>
          ))}
        </ul>
      )}
      <p
        className={`submit-sighting__lookup${status === 'failed' ? ' submit-sighting__lookup--failed' : ''}`}
        role="status"
      >
        {status === 'done' && results.length === 0 && suggestion ? (
          <>
            No places found. Did you mean{' '}
            {/* A button, since it searches again rather than going
                somewhere. */}
            <button
              type="button"
              className="place-search__suggestion"
              onClick={() => searchSuggestion(suggestion)}
            >
              {suggestion}
            </button>
            ?
          </>
        ) : (
          message
        )}
      </p>
    </div>
  )
}

export default PlaceSearch
