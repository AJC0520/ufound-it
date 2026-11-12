import { describe, expect, it } from 'vitest'
import type { SightingCluster } from '../graphql/queries'
import { countries } from '../utils/countries'
import { formatClusterPlace } from '../utils/format-cluster-place'
import { continentForCountryCode } from '../utils/format-continent'

const cluster: SightingCluster = {
  latitude: 41.88,
  longitude: -87.63,
  count: 398,
  sightingId: '1',
  city: 'Chicago',
  state: 'il',
  country: 'us',
  exact: false,
}

describe('formatClusterPlace', () => {
  it('has a continent for every supported country code', () => {
    for (const { code } of countries) {
      expect(continentForCountryCode(code), code).not.toBeNull()
    }
  })

  it('shows only the continent at the world view', () => {
    expect(formatClusterPlace(cluster, 2)).toBe('North America')
  })

  it('shows only the country at a regional view', () => {
    expect(formatClusterPlace(cluster, 3)).toBe('United States')
  })

  it('shows the full U.S. state name at a state-level view', () => {
    expect(formatClusterPlace(cluster, 4)).toBe('Illinois')
  })

  it('shows the city at a close view', () => {
    expect(formatClusterPlace(cluster, 6)).toBe('Chicago')
  })

  it('capitalizes each part of a city name', () => {
    expect(
      formatClusterPlace({ ...cluster, city: 'casa grande/phoenix' }, 6),
    ).toBe('Casa Grande/Phoenix')
  })

  it('omits parenthetical notes from city names', () => {
    expect(
      formatClusterPlace(
        { ...cluster, city: 'casa grande/phoenix (between)' },
        6,
      ),
    ).toBe('Casa Grande/Phoenix')
    expect(
      formatClusterPlace({ ...cluster, city: 'santa rosa area (above)' }, 6),
    ).toBe('Santa Rosa Area')
  })

  it('uses the country outside the U.S. at a state-level view', () => {
    expect(
      formatClusterPlace(
        {
          ...cluster,
          city: 'Oslo',
          state: null,
          country: 'no',
        },
        4,
      ),
    ).toBe('Norway')
  })

  it('shows the continent at the world view outside the U.S.', () => {
    expect(
      formatClusterPlace(
        {
          ...cluster,
          city: 'Oslo',
          state: null,
          country: 'no',
        },
        2,
      ),
    ).toBe('Europe')
  })

  it('keeps an unknown country code visible without guessing a continent', () => {
    expect(
      formatClusterPlace(
        {
          ...cluster,
          city: 'Somewhere',
          state: null,
          country: 'xx',
        },
        2,
      ),
    ).toBe('XX')
  })

  it('uses coordinates only when the pin has no place data', () => {
    expect(
      formatClusterPlace(
        {
          ...cluster,
          city: null,
          state: null,
          country: null,
        },
        2,
      ),
    ).toBe('41.88° N, 87.63° W')
  })
})
