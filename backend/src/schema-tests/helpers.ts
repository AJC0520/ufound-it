import assert from 'node:assert/strict'
import { afterEach, beforeEach, mock } from 'node:test'
import { ApolloServer } from '@apollo/server'
import { pool } from '../db/pool.ts'
import { clearClusterCache } from '../db/sighting-clusters.ts'
import { clearSightingsFacetCache } from '../db/sighting-search.ts'
import type { User } from '../db/users.ts'
import { clearRateLimits } from '../rate-limit.ts'
import { formatError, resolvers, typeDefs } from '../schema.ts'

// The queries run through the real schema and resolvers, but the database
// is replaced by a fake so the tests need no MySQL. The fake records the
// SQL and parameters it receives. That checks what we ask the database
// for, not what MySQL does with it: case-insensitive LIKE comes from the
// column collations, so it cannot be tested here.
type Call = { sql: string; params: unknown[] }
export const calls: Call[] = []

export function sightingRow(id: number) {
  return {
    id,
    datetime: '2005-01-01 00:30:00',
    city: 'Trondheim',
    state: null,
    country: 'no',
    shape: 'light',
    durationSeconds: 120,
    comments: 'Bright light.',
    datePosted: '2005-02-01 00:00:00',
    latitude: 63.43,
    longitude: 10.39,
    userSubmitted: 0,
    locationUncertain: 0,
  }
}

// The places and shapes the search loads once to match words against.
export const PLACES = [
  { id: 1, city: 'oslo', state: null, country: 'no' },
  { id: 2, city: 'new york city', state: 'ny', country: 'us' },
  { id: 3, city: 'st. louis', state: 'mo', country: 'us' },
  { id: 4, city: 'peterborough (canada)', state: 'on', country: 'ca' },
  { id: 5, city: 'london', state: null, country: 'gb' },
  { id: 6, city: 'kyiv', state: null, country: 'ua' },
]
export const SHAPES = [
  { id: 1, name: 'light' },
  { id: 2, name: 'fireball' },
]

/** How many times the search has loaded the places. */
export const placeLoads = { count: 0 }

/** Answers the queries that load the places and shapes, if it is one. */
export function fakePlaces(sql: string) {
  if (sql.startsWith('SELECT LOCATION_ID AS id, CITY')) {
    placeLoads.count++
    return Promise.resolve([PLACES])
  }
  if (sql.startsWith('SELECT SHAPE_ID AS id')) return Promise.resolve([SHAPES])
}

export function fakeDatabase(
  rows: unknown[],
  total = rows.length,
  facets: {
    shapes?: unknown[]
    countries?: unknown[]
    knownShapes?: string[]
  } = {},
) {
  mock.method(pool, 'query', (sql: string, params: unknown[] = []) => {
    const places = fakePlaces(sql)
    if (places) return places
    calls.push({ sql, params })
    if (sql.includes('SELECT COUNT(*) AS total FROM'))
      return Promise.resolve([[{ total }]])
    if (
      facets.knownShapes &&
      sql.includes('SELECT DISTINCT NAME AS value FROM SHAPES')
    )
      return Promise.resolve([facets.knownShapes.map((value) => ({ value }))])
    if (sql.includes('GROUP BY sh.NAME'))
      return Promise.resolve([facets.shapes ?? []])
    if (sql.includes('GROUP BY l.COUNTRY'))
      return Promise.resolve([facets.countries ?? []])
    return Promise.resolve([rows])
  })
}

/** The shapes the fake database has for writes, which validation accepts. */
export const knownShapes = ['disk', 'light', 'triangle']

/**
 * A fake database for createSighting and updateSighting. It answers the
 * shapes lookup that validation does with `knownShapes`, and any other
 * query outside a transaction, such as the edit's ownership check, with
 * `rows`.
 */
export function fakeWriteDatabase(rows: unknown[] = []) {
  fakeDatabase(rows, rows.length, { knownShapes })
}

export const server = new ApolloServer({ typeDefs, resolvers, formatError })

export async function run(
  query: string,
  variables?: Record<string, unknown>,
  user: User | null = null,
) {
  const response = await server.executeOperation(
    { query, variables },
    { contextValue: { user } },
  )
  assert.equal(response.body.kind, 'single')
  const { data, errors } = response.body.singleResult
  assert.equal(errors, undefined)
  // JSON round trip drops the null prototype so deepEqual compares plain objects.
  return JSON.parse(JSON.stringify(data)) as Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
}

export const SIGHTINGS = `
  query ($search: String, $sort: SightingSort, $first: Int, $after: String) {
    sightings(search: $search, sort: $sort, first: $first, after: $after) {
      totalCount
      totalCountCapped
      pageInfo { hasNextPage endCursor }
      edges { cursor node { id } }
    }
  }`

export const listCall = () =>
  calls.find(
    (call) => !call.sql.includes('COUNT(*)') && call.sql.includes('LIMIT ?'),
  )!

/** Empties the recorded calls in place, since importers cannot reassign it. */
export function resetCalls() {
  calls.length = 0
}

/** Starts every test with no recorded calls, caches or rate limits. */
export function resetBetweenTests() {
  beforeEach(() => {
    resetCalls()
    clearClusterCache()
    clearRateLimits()
    clearSightingsFacetCache()
  })
  afterEach(() => {
    mock.restoreAll()
  })
}
