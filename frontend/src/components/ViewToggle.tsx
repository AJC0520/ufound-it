import type { ResultsView } from '../hooks/use-sighting-search'
import './ViewToggle.css'

const views: { value: ResultsView; label: string }[] = [
  { value: 'list', label: 'List' },
  { value: 'map', label: 'Map' },
]

interface ViewToggleProps {
  view: ResultsView
  onChange: (view: ResultsView) => void
}

/**
 * Switches the results between the list and the map. Two buttons that say
 * which is pressed, since neither moves the user to another page.
 */
function ViewToggle({ view, onChange }: ViewToggleProps) {
  return (
    <div role="group" aria-label="Show results as" className="view-toggle">
      {views.map(({ value, label }) => (
        <button
          key={value}
          type="button"
          aria-pressed={view === value}
          onClick={() => onChange(value)}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

export default ViewToggle
