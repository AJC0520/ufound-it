import { render } from '@testing-library/react'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'
import LocationPicker from '../components/LocationPicker'
import SightingMap from '../components/SightingMap'
import { markerIcon } from '../utils/marker-icon'
import { mockSightings } from './mock-sightings'

// The icons the two maps hand to their markers. The maps themselves need a
// real browser layout, so react-leaflet is replaced.
const icons = vi.hoisted(() => [] as unknown[])

vi.mock('react-leaflet', () => ({
  MapContainer: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  TileLayer: () => null,
  Popup: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Marker: ({ icon }: { icon: unknown }) => {
    icons.push(icon)
    return null
  },
  useMap: () => ({ getContainer: () => document.createElement('div') }),
  useMapEvents: () => null,
}))

describe('the shared marker icon', () => {
  it('is built from the images Vite bundles, not from paths Leaflet guesses', () => {
    const { iconUrl, iconRetinaUrl, shadowUrl } = markerIcon.options

    for (const url of [iconUrl, iconRetinaUrl, shadowUrl]) {
      expect(url).toMatch(/marker-(icon|icon-2x|shadow)/)
    }
    expect(iconRetinaUrl).not.toBe(iconUrl)
  })

  it('sits with its tip on the position, and opens popups above itself', () => {
    expect(markerIcon.options.iconSize).toEqual([25, 41])
    expect(markerIcon.options.iconAnchor).toEqual([12, 41])
    expect(markerIcon.options.popupAnchor).toEqual([1, -34])
    expect(markerIcon.options.shadowSize).toEqual([41, 41])
  })

  it('is the one both maps use', () => {
    icons.length = 0

    render(<SightingMap sighting={mockSightings[0]} />)
    render(
      <LocationPicker position={[63.43, 10.39]} onPositionChange={vi.fn()} />,
    )

    expect(icons).toHaveLength(2)
    expect(icons[0]).toBe(markerIcon)
    expect(icons[1]).toBe(markerIcon)
  })
})
