import { fireEvent, render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { KeyboardZoom } from '../components/MapControls'

// Stands in for the map Leaflet creates: its focusable element, with the
// zoom buttons inside, and the zoom calls KeyboardZoom makes.
const map = vi.hoisted(() => ({
  container: document.createElement('div'),
  zoomControl: document.createElement('div'),
  zoom: 5,
  setZoom: vi.fn(),
}))

vi.mock('react-leaflet', () => ({
  useMap: () => ({
    getContainer: () => map.container,
    getZoom: () => map.zoom,
    setZoom: map.setZoom,
    zoomControl: { getContainer: () => map.zoomControl },
  }),
}))

// What Leaflet does when a zoom button is clicked: zoom, then move focus to
// the map whenever the click has screen coordinates (_refocusOnMap).
function leafletButton(label: string) {
  const button = document.createElement('a')
  button.href = '#'
  button.setAttribute('role', 'button')
  button.setAttribute('aria-label', label)
  button.addEventListener('click', (event) => {
    event.preventDefault()
    if (event.screenX > 0 && event.screenY > 0) map.container.focus()
  })
  map.zoomControl.append(button)
  return button
}

describe('KeyboardZoom', () => {
  let zoomIn: HTMLAnchorElement

  beforeEach(() => {
    map.container.replaceChildren(map.zoomControl)
    map.container.tabIndex = 0
    map.zoomControl.replaceChildren()
    map.setZoom.mockClear()
    document.body.replaceChildren(map.container)
    zoomIn = leafletButton('Zoom in')
    render(<KeyboardZoom />)
  })

  it.each([
    ['+', 6],
    ['=', 6],
    ['-', 4],
    ['_', 4],
  ])('zooms with %s while the map has focus', (key, zoom) => {
    const event = new KeyboardEvent('keydown', {
      key,
      bubbles: true,
      cancelable: true,
    })
    map.container.dispatchEvent(event)

    expect(map.setZoom).toHaveBeenCalledWith(zoom)
    // Stopped, so Leaflet's own key handler on the document can't zoom too.
    expect(event.defaultPrevented).toBe(true)
  })

  it('leaves other keys, Ctrl+key and keys on the buttons alone', () => {
    fireEvent.keyDown(map.container, { key: 'a' })
    // Ctrl and - zooms the browser page, not the map.
    fireEvent.keyDown(map.container, { key: '-', ctrlKey: true })
    fireEvent.keyDown(zoomIn, { key: '+' })

    expect(map.setZoom).not.toHaveBeenCalled()
  })

  it('keeps focus on a zoom button pressed with the keyboard', () => {
    zoomIn.focus()
    // Chrome gives keyboard clicks screen coordinates, but no click count.
    fireEvent.click(zoomIn, { detail: 0, screenX: 100, screenY: 100 })

    expect(zoomIn).toHaveFocus()
  })

  it('lets a mouse click move focus to the map, as Leaflet does', () => {
    zoomIn.focus()
    fireEvent.click(zoomIn, { detail: 1, screenX: 100, screenY: 100 })

    expect(map.container).toHaveFocus()
  })
})
