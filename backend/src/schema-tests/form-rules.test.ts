import assert from 'node:assert/strict'
import { describe, it, mock } from 'node:test'
import { pool } from '../db/pool.ts'
import type { User } from '../db/users.ts'
import {
  calls,
  fakeWriteDatabase,
  resetBetweenTests,
  server,
  sightingRow,
} from './helpers.ts'

resetBetweenTests()

// Everything the report form blocks, sent straight to the API the way a
// script past the form could. Each must fail with BAD_USER_INPUT on the
// field the form would mark, for both creating and editing, and must not
// write anything.
describe('form rules enforced by the API', () => {
  const owner: User = { id: 41, createdAt: '2026-01-01T00:00:00.000Z' }
  const valid = {
    datetime: '2024-03-10T21:15',
    city: 'Trondheim',
    state: null,
    country: 'no',
    shape: 'light',
    durationSeconds: 120,
    comments: 'Bright light.',
    latitude: 63.43,
    longitude: 10.39,
  }
  const mutations = {
    createSighting: `mutation ($input: CreateSightingInput!) {
      createSighting(input: $input) { id }
    }`,
    updateSighting: `mutation ($input: CreateSightingInput!) {
      updateSighting(id: "1", input: $input) { id }
    }`,
  }

  const invalid: [string, Record<string, unknown>, string][] = [
    ['an empty city', { city: '   ' }, 'city'],
    ['a city longer than 255 characters', { city: 'x'.repeat(256) }, 'city'],
    ['an empty country', { country: '' }, 'country'],
    ['a country name instead of a code', { country: 'Norway' }, 'country'],
    ['a code that is not a country', { country: 'eu' }, 'country'],
    ['a state outside the United States', { state: 'tx' }, 'state'],
    [
      'a state longer than 255 characters',
      { country: 'us', state: 'x'.repeat(256) },
      'state',
    ],
    ['an empty shape', { shape: '' }, 'shape'],
    ['a shape that is not in the database', { shape: 'teapot' }, 'shape'],
    ['an empty description', { comments: ' ' }, 'comments'],
    [
      'a description longer than 2000 characters',
      { comments: 'x'.repeat(2001) },
      'comments',
    ],
    ['an empty date', { datetime: '' }, 'datetime'],
    [
      'a date that does not exist',
      { datetime: '2023-02-30T10:00' },
      'datetime',
    ],
    ['a date in the future', { datetime: '2999-01-01T00:00' }, 'datetime'],
    ['a date before 1900', { datetime: '1899-12-31T23:59' }, 'datetime'],
    ['a duration of 0 seconds', { durationSeconds: 0 }, 'durationSeconds'],
    ['a negative duration', { durationSeconds: -60 }, 'durationSeconds'],
    [
      'a duration over one year',
      { durationSeconds: 31_536_001 },
      'durationSeconds',
    ],
    ['a latitude over 90', { latitude: 90.5 }, 'latitude'],
    ['a latitude under -90', { latitude: -91 }, 'latitude'],
    ['a longitude over 180', { longitude: 180.5 }, 'longitude'],
    ['a longitude under -180', { longitude: -181 }, 'longitude'],
  ]

  // The owned sighting updateSighting checks before validating.
  function fakeOwnedSighting() {
    fakeWriteDatabase([{ ...sightingRow(1), createdByUserId: owner.id }])
    mock.method(pool, 'getConnection', async () => {
      assert.fail('Invalid input must not start a write')
    })
  }

  async function firstError(query: string, input: Record<string, unknown>) {
    const response = await server.executeOperation(
      { query, variables: { input } },
      { contextValue: { user: owner, clientIp: '203.0.113.7' } },
    )
    assert.equal(response.body.kind, 'single')
    if (response.body.kind !== 'single') throw new Error('Expected single')
    return response.body.singleResult.errors?.[0]
  }

  for (const [mutation, query] of Object.entries(mutations)) {
    for (const [name, change, field] of invalid) {
      it(`${mutation} rejects ${name}`, async () => {
        fakeOwnedSighting()
        const error = await firstError(query, { ...valid, ...change })
        assert.equal(error?.extensions?.code, 'BAD_USER_INPUT')
        assert.deepEqual(
          (error?.extensions?.fieldErrors as { field: string }[]).map(
            (fieldError) => fieldError.field,
          ),
          [field],
        )
        assert.equal(
          calls.some((call) => /^\s*(INSERT|UPDATE|DELETE)/.test(call.sql)),
          false,
        )
      })
    }

    // These never reach the resolver: GraphQL rejects the variables because
    // they do not match the input type, as a form could never send them.
    for (const [name, change] of [
      ['a fractional duration', { durationSeconds: 1.5 }],
      ['a latitude that is not a number', { latitude: 'north' }],
      ['a missing required field', { comments: undefined }],
      ['a field the input does not have', { userId: 1 }],
    ] as const) {
      it(`${mutation} rejects ${name} before running`, async () => {
        fakeOwnedSighting()
        const error = await firstError(query, { ...valid, ...change })
        assert.equal(error?.extensions?.code, 'BAD_USER_INPUT')
        assert.deepEqual(calls, [])
      })
    }
  }

  it('accepts a state in the United States', async () => {
    fakeWriteDatabase()
    mock.method(pool, 'getConnection', async () => ({
      beginTransaction: async () => {},
      query: async (sql: string, params: unknown[]) => {
        calls.push({ sql, params })
        if (sql.startsWith('SELECT LOCATION_ID')) return [[{ LOCATION_ID: 7 }]]
        if (sql.startsWith('SELECT SHAPE_ID')) return [[{ SHAPE_ID: 3 }]]
        if (sql.startsWith('INSERT INTO UFO_SIGHTINGS'))
          return [{ insertId: 50 }]
        return [[{ ...sightingRow(50), userSubmitted: 1 }]]
      },
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
    }))
    const error = await firstError(mutations.createSighting, {
      ...valid,
      city: 'Phoenix',
      state: 'AZ',
      country: 'us',
    })
    assert.equal(error, undefined)
    const location = calls.find((call) =>
      call.sql.startsWith('SELECT LOCATION_ID'),
    )!
    assert.deepEqual(location.params, ['phoenix', 'az', 'us'])
  })

  it('never adds a shape to the database', async () => {
    fakeWriteDatabase()
    mock.method(pool, 'getConnection', async () => ({
      beginTransaction: async () => {},
      query: async (sql: string, params: unknown[]) => {
        calls.push({ sql, params })
        if (sql.startsWith('SELECT LOCATION_ID')) return [[{ LOCATION_ID: 7 }]]
        // The shape was removed between validation and the write.
        if (sql.startsWith('SELECT SHAPE_ID')) return [[]]
        return [[]]
      },
      commit: async () => assert.fail('Must not commit'),
      rollback: async () => {},
      release: () => {},
    }))
    const error = await firstError(mutations.createSighting, valid)
    assert.equal(error?.extensions?.code, 'BAD_USER_INPUT')
    assert.equal(
      calls.some((call) => call.sql.includes('INSERT INTO SHAPES')),
      false,
    )
    assert.equal(
      calls.some((call) => call.sql.startsWith('INSERT INTO UFO_SIGHTINGS')),
      false,
    )
  })
})
