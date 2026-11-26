import assert from 'node:assert/strict'
import { beforeEach, describe, it, mock } from 'node:test'
import { pool } from '../db/pool.ts'
import type { User } from '../db/users.ts'
import { rateLimits } from '../rate-limit.ts'
import {
  fakeWriteDatabase,
  resetBetweenTests,
  server,
  sightingRow,
} from './helpers.ts'

resetBetweenTests()

describe('rate limits', () => {
  const user: User = {
    id: 41,
    createdAt: '2026-01-01T00:00:00.000Z',
  }
  const input = {
    datetime: '2005-01-01T00:30',
    city: 'Trondheim',
    state: null,
    country: 'no',
    shape: 'light',
    durationSeconds: 120,
    comments: 'Bright light.',
    latitude: 63.43,
    longitude: 10.39,
  }
  const create = `mutation ($input: CreateSightingInput!) {
    createSighting(input: $input) { id }
  }`
  const createUser = `mutation { createAnonymousUser { key } }`

  let inserts: number
  beforeEach(() => {
    inserts = 0
    // Answers the shapes lookup that validation does.
    fakeWriteDatabase()
    mock.method(pool, 'getConnection', async () => ({
      beginTransaction: async () => {},
      query: async (sql: string) => {
        if (sql.startsWith('SELECT LOCATION_ID')) return [[{ LOCATION_ID: 7 }]]
        if (sql.startsWith('SELECT SHAPE_ID')) return [[{ SHAPE_ID: 3 }]]
        if (sql.startsWith('INSERT INTO UFO_SIGHTINGS')) {
          inserts++
          return [{ insertId: 50 }]
        }
        return [[{ ...sightingRow(50), userSubmitted: 1 }]]
      },
      execute: async () => {
        inserts++
        return [{ insertId: 9 }]
      },
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
    }))
  })

  async function send(
    query: string,
    clientIp: string,
    variables?: Record<string, unknown>,
  ) {
    const response = await server.executeOperation(
      { query, variables },
      { contextValue: { user, clientIp } },
    )
    assert.equal(response.body.kind, 'single')
    if (response.body.kind !== 'single') throw new Error('unreachable')
    return response.body.singleResult.errors?.[0]
  }

  // Read from the limiters, so the tests follow the limits when they change.
  const sightingLimit = rateLimits.createSighting.limit
  const userLimit = rateLimits.createAnonymousUser.limit

  it('lets one IP submit up to the sighting limit, then fails with RATE_LIMITED', async () => {
    for (let i = 0; i < sightingLimit; i++) {
      assert.equal(await send(create, '203.0.113.7', { input }), undefined)
    }
    const error = await send(create, '203.0.113.7', { input })
    const { windowMs } = rateLimits.createSighting
    assert.equal(error?.extensions?.code, 'RATE_LIMITED')
    assert.equal(error?.extensions?.retryAfterSeconds, windowMs / 1000)
    assert.match(
      error?.message ?? '',
      new RegExp(`Try again in ${windowMs / 60_000} minutes?\\.$`),
    )
    assert.equal(inserts, sightingLimit)
  })

  it('still lets other IPs submit', async () => {
    for (let i = 0; i <= sightingLimit; i++) {
      await send(create, '203.0.113.7', { input })
    }
    assert.equal(await send(create, '198.51.100.2', { input }), undefined)
  })

  it('does not count submissions that fail validation', async () => {
    for (let i = 0; i < sightingLimit; i++) {
      const error = await send(create, '203.0.113.7', {
        input: { ...input, comments: '' },
      })
      assert.equal(error?.extensions?.code, 'BAD_USER_INPUT')
    }
    assert.equal(await send(create, '203.0.113.7', { input }), undefined)
  })

  it('lets one IP create up to the user limit, so new accounts cannot get past the limit', async () => {
    for (let i = 0; i < userLimit; i++) {
      assert.equal(await send(createUser, '203.0.113.7'), undefined)
    }
    const error = await send(createUser, '203.0.113.7')
    assert.equal(error?.extensions?.code, 'RATE_LIMITED')
    assert.equal(inserts, userLimit)
    assert.equal(await send(createUser, '198.51.100.2'), undefined)
  })
})
