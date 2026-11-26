import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  validateCreateSighting,
  type CreateSightingInput,
} from './validate-sighting.ts'

// Fixed clock so "not in the future" does not depend on when tests run.
const now = new Date('2026-06-15T12:00:00Z')
// What the shapes query would return from the database.
const knownShapes = ['disk', 'light', 'triangle']

const valid: CreateSightingInput = {
  datetime: '2024-03-10T21:15',
  city: ' Trondheim ',
  state: '',
  country: 'NO',
  shape: 'Light',
  durationSeconds: 120,
  comments: 'Bright light hovering over the fjord.',
  latitude: 63.43,
  longitude: 10.39,
}

function errorFields(input: CreateSightingInput): string[] {
  const result = validateCreateSighting(input, knownShapes, now)
  return result.ok ? [] : result.errors.map((error) => error.field)
}

describe('validateCreateSighting', () => {
  it('accepts valid input and normalizes it', () => {
    const result = validateCreateSighting(valid, knownShapes, now)
    assert.deepEqual(result, {
      ok: true,
      value: {
        datetime: '2024-03-10T21:15:00',
        city: 'trondheim',
        state: null,
        country: 'no',
        shape: 'light',
        durationSeconds: 120,
        comments: 'Bright light hovering over the fjord.',
        latitude: 63.43,
        longitude: 10.39,
      },
    })
  })

  it('rejects blank required text fields', () => {
    assert.deepEqual(
      errorFields({
        ...valid,
        city: '  ',
        country: '',
        shape: '',
        comments: '',
      }),
      ['city', 'country', 'shape', 'comments'],
    )
  })

  it('rejects text longer than the database columns', () => {
    assert.deepEqual(errorFields({ ...valid, shape: 'x'.repeat(101) }), [
      'shape',
    ])
    assert.deepEqual(errorFields({ ...valid, comments: 'x'.repeat(2001) }), [
      'comments',
    ])
  })

  it('rejects coordinates out of range', () => {
    assert.deepEqual(errorFields({ ...valid, latitude: 90.1 }), ['latitude'])
    assert.deepEqual(errorFields({ ...valid, longitude: -180.1 }), [
      'longitude',
    ])
  })

  it('accepts coordinates on the boundary', () => {
    assert.deepEqual(
      errorFields({ ...valid, latitude: -90, longitude: 180 }),
      [],
    )
  })

  it('rejects durations outside 1 second to 1 year', () => {
    assert.deepEqual(errorFields({ ...valid, durationSeconds: 0 }), [
      'durationSeconds',
    ])
    assert.deepEqual(errorFields({ ...valid, durationSeconds: 31_536_001 }), [
      'durationSeconds',
    ])
  })

  it('rejects malformed and impossible datetimes', () => {
    for (const datetime of [
      '2024-03-10',
      '2024-03-10 21:15',
      '2024-03-10T21:15Z',
      '2023-02-29T10:00',
      '2024-13-01T10:00',
      '2024-03-10T24:00',
    ]) {
      assert.deepEqual(
        errorFields({ ...valid, datetime }),
        ['datetime'],
        datetime,
      )
    }
  })

  it('rejects datetimes in the future or before 1900', () => {
    assert.deepEqual(errorFields({ ...valid, datetime: '2026-06-17T00:00' }), [
      'datetime',
    ])
    assert.deepEqual(errorFields({ ...valid, datetime: '1899-12-31T23:59' }), [
      'datetime',
    ])
  })

  it('allows a local time slightly ahead of the server clock', () => {
    // 12:00 UTC is 23:00 in UTC+11, so this is the past for that observer.
    assert.deepEqual(
      errorFields({ ...valid, datetime: '2026-06-15T23:00' }),
      [],
    )
  })

  it('accepts only the country codes the form offers', () => {
    for (const country of ['us', 'GB', ' se ']) {
      assert.deepEqual(errorFields({ ...valid, country }), [], country)
    }
    // Names, made-up codes and codes that are not countries (EU, UN).
    for (const country of ['Norway', 'xx', 'eu', 'un', 'nor', 'n']) {
      assert.deepEqual(errorFields({ ...valid, country }), ['country'], country)
    }
  })

  it('accepts only shapes that are already in the database', () => {
    assert.deepEqual(errorFields({ ...valid, shape: 'TRIANGLE' }), [])
    assert.deepEqual(errorFields({ ...valid, shape: 'teapot' }), ['shape'])
  })

  it('rejects every shape when the database has none', () => {
    const result = validateCreateSighting(valid, [], now)
    assert.equal(result.ok, false)
  })

  it('reports a too long shape once, not also as unknown', () => {
    const result = validateCreateSighting(
      { ...valid, shape: 'x'.repeat(101) },
      knownShapes,
      now,
    )
    assert.equal(result.ok, false)
    if (result.ok) return
    assert.equal(result.errors.length, 1)
    assert.match(result.errors[0].message, /at most 100/)
  })

  it('accepts a state only in the United States', () => {
    const result = validateCreateSighting(
      { ...valid, country: 'us', state: ' TX ' },
      knownShapes,
      now,
    )
    assert.equal(result.ok && result.value.state, 'tx')
    assert.deepEqual(errorFields({ ...valid, country: 'no', state: 'tx' }), [
      'state',
    ])
    // An empty state means no state, which is fine anywhere.
    assert.deepEqual(errorFields({ ...valid, country: 'no', state: '  ' }), [])
    assert.deepEqual(errorFields({ ...valid, country: 'no', state: null }), [])
  })

  it('rejects a state longer than the database column', () => {
    assert.deepEqual(
      errorFields({ ...valid, country: 'us', state: 'x'.repeat(256) }),
      ['state'],
    )
  })

  it('rejects comments that are only whitespace', () => {
    assert.deepEqual(errorFields({ ...valid, comments: ' \n\t ' }), [
      'comments',
    ])
  })

  it('accepts durations on the boundary', () => {
    for (const durationSeconds of [1, 31_536_000]) {
      assert.deepEqual(errorFields({ ...valid, durationSeconds }), [])
    }
  })

  it('accepts the earliest allowed year', () => {
    assert.deepEqual(
      errorFields({ ...valid, datetime: '1900-01-01T00:00' }),
      [],
    )
  })

  it('reports every invalid field at once', () => {
    assert.deepEqual(
      errorFields({ ...valid, city: '', latitude: 200, durationSeconds: -5 }),
      ['city', 'durationSeconds', 'latitude'],
    )
  })
})
