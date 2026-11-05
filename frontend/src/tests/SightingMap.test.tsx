import type { ReactNode } from 'react'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import SightingMap from '../components/SightingMap'
import { mockSightings } from './mock-sightings'

type MapProps = {
  children: ReactNode
  center: [number, number]
  zoom: number
  dragging: boolean
  zoomControl: boolean
  doubleClickZoom: boolean
  touchZoom: boolean
  boxZoom: boolean
  keyboard: boolean
}

// Stands in for the element Leaflet creates, which MapLabel names.
const leafletContainer = vi.hoisted(() => document.createElement('div'))

vi.mock('react-leaflet', () => ({
  MapContainer: ({
    children,
    center,
    zoom,
    dragging,
    zoomControl,
    keyboard,
  }: MapProps) => (
    <div
      data-testid="map-container"
      data-center={center.join(',')}
      data-zoom={zoom}
      data-dragging={dragging}
      data-zoom-control={zoomControl}
      data-keyboard={keyboard}
    >
      {children}
    </div>
  ),
  TileLayer: ({ url }: { url: string }) => (
    <div data-testid="tile-layer" data-url={url} />
  ),
  Marker: ({
    position,
    children,
  }: {
    position: [number, number]
    children: ReactNode
  }) => (
    <div data-testid="map-marker" data-position={position.join(',')}>
      {children}
    </div>
  ),
  Popup: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  useMap: () => ({ getContainer: () => leafletContainer }),
}))

describe('SightingMap', () => {
  it('shows the sighting location on a non-interactive thumbnail by default', () => {
    const sighting = mockSightings[0]
    render(<SightingMap sighting={sighting} />)

    // The heading link next to it already names the place, so the thumbnail
    // is hidden from screen readers and the Tab order.
    expect(screen.getByTestId('map-container').parentElement).toHaveAttribute(
      'inert',
    )
    expect(screen.getByTestId('map-container')).toHaveAttribute(
      'data-center',
      `${sighting.latitude},${sighting.longitude}`,
    )
    expect(screen.getByTestId('map-container')).toHaveAttribute(
      'data-zoom',
      '10',
    )
    expect(screen.getByTestId('map-container')).toHaveAttribute(
      'data-dragging',
      'false',
    )
    expect(screen.getByTestId('map-container')).toHaveAttribute(
      'data-zoom-control',
      'false',
    )
    expect(screen.getByTestId('map-marker')).toHaveAttribute(
      'data-position',
      `${sighting.latitude},${sighting.longitude}`,
    )
    expect(
      screen.getByText('San Marcos, TX, United States'),
    ).toBeInTheDocument()
  })

  it('shows a placeholder instead of a map when coordinates are missing', () => {
    render(
      <SightingMap
        sighting={{ ...mockSightings[0], latitude: null, longitude: null }}
      />,
    )

    expect(screen.getByText('No map location')).toBeInTheDocument()
    expect(screen.queryByTestId('map-container')).not.toBeInTheDocument()
  })

  it('enables map controls when interactive', () => {
    render(<SightingMap sighting={mockSightings[0]} interactive zoom={11} />)

    expect(screen.getByTestId('map-container')).toHaveAttribute(
      'data-zoom',
      '11',
    )
    expect(screen.getByTestId('map-container')).toHaveAttribute(
      'data-dragging',
      'true',
    )
    expect(screen.getByTestId('map-container')).toHaveAttribute(
      'data-zoom-control',
      'true',
    )
    expect(screen.getByTestId('map-container')).toHaveAttribute(
      'data-keyboard',
      'true',
    )
    expect(
      screen.getByTestId('map-container').parentElement,
    ).not.toHaveAttribute('inert')
    expect(leafletContainer).toHaveAttribute('role', 'region')
    expect(leafletContainer).toHaveAttribute(
      'aria-label',
      'Map showing San Marcos, TX, United States',
    )
  })
})
