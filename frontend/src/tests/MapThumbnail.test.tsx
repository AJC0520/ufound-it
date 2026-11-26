import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import MapThumbnail from '../components/MapThumbnail'
import { mockSightings } from './mock-sightings'

// jsdom has no IntersectionObserver, and without one the thumbnail shows at
// once. This stands in for it, so a test decides when a row scrolls into view.
class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = []
  options?: IntersectionObserverInit
  callback: IntersectionObserverCallback
  element: Element | null = null

  constructor(
    callback: IntersectionObserverCallback,
    options?: IntersectionObserverInit,
  ) {
    this.callback = callback
    this.options = options
    FakeIntersectionObserver.instances.push(this)
  }

  observe(element: Element) {
    this.element = element
  }

  disconnect() {}

  scrollIntoView() {
    act(() =>
      this.callback(
        [
          {
            isIntersecting: true,
            target: this.element,
          } as IntersectionObserverEntry,
        ],
        this as unknown as IntersectionObserver,
      ),
    )
  }
}

// San Marcos, TX.
const sighting = mockSightings[0]

describe('MapThumbnail', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    FakeIntersectionObserver.instances = []
  })

  it('shows the tiles around the sighting, with a pin on the centre', () => {
    const { container } = render(<MapThumbnail sighting={sighting} />)

    const tiles = container.querySelectorAll<HTMLImageElement>(
      '.map-thumbnail__tiles .map-thumbnail__tile',
    )
    // A 240 x 180 window is cut from one to four tiles.
    expect(tiles.length).toBeGreaterThanOrEqual(1)
    expect(tiles.length).toBeLessThanOrEqual(4)
    for (const tile of tiles) {
      expect(tile.src).toMatch(
        /^https:\/\/tile\.openstreetmap\.org\/5\/\d+\/\d+\.png$/,
      )
    }
    // Not a Leaflet map, which has its own tiles and scripts.
    expect(container.querySelector('.leaflet-container')).toBeNull()
    const pin = container.querySelector('.map-thumbnail__pin')
    expect(pin).toHaveAttribute('width', '30')
    expect(pin).toHaveAttribute('height', '42')
  })

  it('draws the reported shape in the pin, with one drawing for the rest', () => {
    const glyph = (shape: string | null) => {
      const { container, unmount } = render(
        <MapThumbnail sighting={{ ...sighting, shape }} />,
      )
      const html = container.querySelector('.shape-pin__glyph')!.innerHTML
      unmount()
      return html
    }

    expect(glyph('triangle')).not.toBe(glyph('disk'))
    // Rare spellings share a drawing with the common one.
    expect(glyph('delta')).toBe(glyph('triangle'))
    // Shapes without their own drawing, and no shape, get a question mark.
    expect(glyph('other')).toBe(glyph(null))
    expect(glyph('Something new')).toBe(glyph(null))
  })

  it('places each tile by its offset from the corner of the window', () => {
    const { container } = render(<MapThumbnail sighting={sighting} />)

    for (const tile of container.querySelectorAll<HTMLElement>(
      '.map-thumbnail__tile',
    )) {
      expect(tile.style.left).toMatch(/^-?\d+px$/)
      expect(tile.style.top).toMatch(/^-?\d+px$/)
    }
  })

  it('keeps the space for each picture before it has loaded', () => {
    const { container } = render(<MapThumbnail sighting={sighting} />)

    for (const tile of container.querySelectorAll('.map-thumbnail__tile')) {
      expect(tile).toHaveAttribute('width', '256')
      expect(tile).toHaveAttribute('height', '256')
    }
  })

  it('is hidden from screen readers, since the heading next to it has the place', () => {
    const { container } = render(<MapThumbnail sighting={sighting} />)

    expect(container.querySelector('.map-thumbnail')).toHaveAttribute(
      'aria-hidden',
      'true',
    )
    for (const image of container.querySelectorAll('img')) {
      expect(image).toHaveAttribute('alt', '')
    }
  })

  it('says so when the sighting has no position', () => {
    const { container } = render(
      <MapThumbnail
        sighting={{ ...sighting, latitude: null, longitude: null }}
      />,
    )

    expect(screen.getByText('No map location')).toBeInTheDocument()
    expect(container.querySelector('img')).toBeNull()
  })

  it('shows nothing for users who have asked for less data', () => {
    vi.stubGlobal('navigator', { connection: { saveData: true } })
    const { container } = render(<MapThumbnail sighting={sighting} />)

    expect(container).toBeEmptyDOMElement()
  })

  describe('loading', () => {
    beforeEach(() => {
      vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
    })

    it('fetches no tile until the row is near the screen', () => {
      const { container } = render(<MapThumbnail sighting={sighting} />)

      expect(FakeIntersectionObserver.instances[0].options?.rootMargin).toBe(
        '200px',
      )
      expect(container.querySelector('img')).toBeNull()

      FakeIntersectionObserver.instances[0].scrollIntoView()

      expect(
        container.querySelector('.map-thumbnail__tile'),
      ).toBeInTheDocument()
    })
  })
})
