import { describe, expect, it } from 'vitest'
import type { SightingSortOption, UfoSighting } from '../types/ufo-sighting'
import {
  filterSightings,
  searchSightings,
  sortSightings,
} from '../utils/filter-sightings'

const sightings: UfoSighting[] = [
  {
    id: 'b',
    datetime: '2002-01-01T00:00:00',
    city: 'Oslo',
    state: '',
    country: 'no',
    shape: 'light',
    durationSeconds: 30,
    comments: 'A silent glow',
    datePosted: '2002-01-02',
    latitude: 59.9,
    longitude: 10.7,
  },
  {
    id: 'a',
    datetime: '2001-01-01T00:00:00',
    city: 'Bergen',
    state: '',
    country: 'no',
    shape: 'triangle',
    durationSeconds: 60,
    comments: 'Three lights',
    datePosted: '2001-01-02',
    latitude: 60.4,
    longitude: 5.3,
  },
]

describe('sighting filtering and sorting', () => {
  it('matches city, shape, and comments case-insensitively', () => {
    expect(filterSightings(sightings, 'OSLO').map(({ id }) => id)).toEqual([
      'b',
    ])
    expect(filterSightings(sightings, 'TRIANGLE').map(({ id }) => id)).toEqual([
      'a',
    ])
    expect(
      filterSightings(sightings, 'silent glow').map(({ id }) => id),
    ).toEqual(['b'])
  })

  it('treats a whitespace-only query as empty', () => {
    expect(filterSightings(sightings, '  ')).toBe(sightings)
  })

  it.each([
    ['date-desc', ['b', 'a']],
    ['date-asc', ['a', 'b']],
    ['city-asc', ['a', 'b']],
    ['shape-asc', ['b', 'a']],
  ] as [SightingSortOption, string[]][])(
    'sorts by %s without mutating input',
    (sort, ids) => {
      const original = [...sightings]
      expect(sortSightings(sightings, sort).map(({ id }) => id)).toEqual(ids)
      expect(sightings).toEqual(original)
    },
  )

  it('filters before sorting in the combined search helper', () => {
    expect(
      searchSightings(sightings, 'lights', 'city-asc').map(({ id }) => id),
    ).toEqual(['a'])
  })
})
