import { describe, expect, it } from 'vitest'
import type { UfoSighting } from '../types/ufo-sighting'
import {
  formatCoordinates,
  formatCountry,
  formatDate,
  formatDuration,
  formatLocation,
  formatShape,
} from '../utils/format-sighting'

const sighting: UfoSighting = {
  id: '1',
  datetime: '2000-01-02T12:00:00',
  city: 'Oslo',
  state: 'os',
  country: 'no',
  shape: 'light',
  durationSeconds: 60,
  comments: 'A light in the sky',
  datePosted: '2000-01-03',
  latitude: 59.9,
  longitude: 10.7,
  userSubmitted: false,
  locationUncertain: false,
  ownedByMe: false,
  favoritedByMe: false,
}

describe('sighting formatters', () => {
  it('formats duration in seconds, whole minutes, and mixed units', () => {
    expect(formatDuration(42)).toBe('42 sec')
    expect(formatDuration(120)).toBe('2 min')
    expect(formatDuration(125)).toBe('2 min 5 sec')
  })

  it('names a known country code in either case', () => {
    expect(formatCountry('no')).toBe('Norway')
    expect(formatCountry('GB')).toBe('United Kingdom')
  })

  it('shows a code that is not a country as it is, in uppercase', () => {
    expect(formatCountry('eu')).toBe('EU')
    expect(formatCountry('xx')).toBe('XX')
  })

  it('says when the country is missing', () => {
    expect(formatCountry(null)).toBe('Unknown country')
    expect(formatCountry('')).toBe('Unknown country')
    expect(formatCountry('  ')).toBe('Unknown country')
  })

  it('formats a location with the state code and the country name', () => {
    expect(formatLocation(sighting)).toBe('Oslo, OS, Norway')
    expect(formatLocation({ ...sighting, state: '' })).toBe('Oslo, Norway')
    expect(formatLocation({ ...sighting, country: 'xx' })).toBe('Oslo, OS, XX')
    expect(formatLocation({ ...sighting, state: null, country: null })).toBe(
      'Oslo, Unknown country',
    )
  })

  it('falls back to readable text when the API returns null', () => {
    expect(formatDate(null)).toBe('Unknown date')
    expect(formatDate('not a date')).toBe('Unknown date')
    expect(formatDuration(null)).toBe('Unknown')
    expect(formatShape(null)).toBe('Unknown')
    expect(formatLocation({ ...sighting, city: null })).toBe(
      'Unknown location, OS, Norway',
    )
    expect(
      formatLocation({ ...sighting, city: null, state: null, country: null }),
    ).toBe('Unknown location')
  })

  it('formats dates using the English medium date style', () => {
    expect(formatDate('2000-01-02T12:00:00')).toBe(
      new Intl.DateTimeFormat('en', { dateStyle: 'medium' }).format(
        new Date('2000-01-02T12:00:00'),
      ),
    )
  })

  it('formats a date without a time as that day in any time zone', () => {
    // Read as UTC, the date would be May 2 west of UTC.
    expect(formatDate('2001-05-03')).toBe('May 3, 2001')
  })

  it('formats coordinates with hemispheres and four decimals', () => {
    expect(formatCoordinates(59.9138688, 10.7522454)).toBe(
      '59.9139° N, 10.7522° E',
    )
    expect(formatCoordinates(-33.8688, -151.2093)).toBe(
      '33.8688° S, 151.2093° W',
    )
    expect(formatCoordinates(null, 10.75)).toBe('Unknown')
    expect(formatCoordinates(59.91, null)).toBe('Unknown')
  })
})
