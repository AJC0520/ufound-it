import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import { ApolloServer } from '@apollo/server'
import { pool } from './db/pool.ts'
import { clearClusterCache, clearSightingsFacetCache } from './db/sightings.ts'
import type { User } from './db/users.ts'
import { clearRateLimits, rateLimits } from './rate-limit.ts'
import { resolvers, typeDefs } from './schema.ts'

// The queries run through the real schema and resolvers, but the database
// is replaced by a fake so the tests need no MySQL. The fake records the
// SQL and parameters it receives. That checks what we ask the database
// for, not what MySQL does with it: case-insensitive LIKE comes from the
// column collations, so it cannot be tested here.
type Call = { sql: string; params: unknown[] }
let calls: Call[]

function sightingRow(id: number) {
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
const PLACES = [
  { id: 1, city: 'oslo', state: null, country: 'no' },
  { id: 2, city: 'new york city', state: 'ny', country: 'us' },
  { id: 3, city: 'st. louis', state: 'mo', country: 'us' },
  { id: 4, city: 'peterborough (canada)', state: 'on', country: 'ca' },
]
const SHAPES = [
  { id: 1, name: 'light' },
  { id: 2, name: 'fireball' },
]

let placeLoads = 0

function fakePlaces(sql: string) {
  if (sql.startsWith('SELECT LOCATION_ID AS id, CITY')) {
    placeLoads++
    return Promise.resolve([PLACES])
  }
  if (sql.startsWith('SELECT SHAPE_ID AS id')) return Promise.resolve([SHAPES])
}

function fakeDatabase(
  rows: unknown[],
  total = rows.length,
  facets: { shapes?: unknown[]; countries?: unknown[] } = {},
) {
  mock.method(pool, 'query', (sql: string, params: unknown[] = []) => {
    const places = fakePlaces(sql)
    if (places) return places
    calls.push({ sql, params })
    if (sql.includes('SELECT COUNT(*) AS total FROM'))
      return Promise.resolve([[{ total }]])
    if (sql.includes('GROUP BY sh.NAME'))
      return Promise.resolve([facets.shapes ?? []])
    if (sql.includes('GROUP BY l.COUNTRY'))
      return Promise.resolve([facets.countries ?? []])
    return Promise.resolve([rows])
  })
}

const server = new ApolloServer({ typeDefs, resolvers })

async function run(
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

const SIGHTINGS = `
  query ($search: String, $sort: SightingSort, $first: Int, $after: String) {
    sightings(search: $search, sort: $sort, first: $first, after: $after) {
      totalCount
      totalCountCapped
      pageInfo { hasNextPage endCursor }
      edges { cursor node { id } }
    }
  }`

const listCall = () =>
  calls.find(
    (call) => !call.sql.includes('COUNT(*)') && call.sql.includes('LIMIT ?'),
  )!

beforeEach(() => {
  calls = []
  clearClusterCache()
  clearRateLimits()
  clearSightingsFacetCache()
})
afterEach(() => {
  mock.restoreAll()
})

describe('sighting deletion', () => {
  const owner: User = {
    id: 41,
    createdAt: '2026-01-01T00:00:00.000Z',
  }
  const mutation = 'mutation ($id: ID!) { deleteSighting(id: $id) }'

  function fakeDelete(createdByUserId: number | null = owner.id) {
    const state = { exists: true }
    mock.method(pool, 'query', async (sql: string, params: unknown[]) => {
      calls.push({ sql, params })
      const deleted =
        state.exists && params[0] === '1' && params[1] === createdByUserId
      if (deleted) state.exists = false
      return [{ affectedRows: deleted ? 1 : 0 }]
    })
    return state
  }

  async function failure(user: User | null, id = '1') {
    const response = await server.executeOperation(
      { query: mutation, variables: { id } },
      { contextValue: { user } },
    )
    assert.equal(response.body.kind, 'single')
    if (response.body.kind !== 'single')
      throw new Error('Expected single response')
    return response.body.singleResult.errors?.[0]
  }

  it('atomically deletes only the owned report and returns its ID', async () => {
    const state = fakeDelete()
    assert.deepEqual(await run(mutation, { id: '1' }, owner), {
      deleteSighting: '1',
    })
    assert.equal(state.exists, false)
    assert.equal(calls.length, 1)
    assert.equal(
      calls[0].sql,
      'DELETE FROM UFO_SIGHTINGS WHERE UFO_SIGHTING_ID = ? AND CREATED_BY_USER_ID = ?',
    )
    assert.deepEqual(calls[0].params, ['1', owner.id])
    assert.equal(
      calls.some((call) => call.sql.includes('FAVORITES')),
      false,
    )
  })

  it('rejects another user without deleting the report', async () => {
    const state = fakeDelete()
    assert.equal(
      (await failure({ ...owner, id: 42 }))?.extensions.code,
      'FORBIDDEN',
    )
    assert.deepEqual(calls[0].params, ['1', 42])
    assert.equal(state.exists, true)
  })

  it('rejects a missing key without querying the database', async () => {
    const state = fakeDelete()
    assert.equal((await failure(null))?.extensions.code, 'FORBIDDEN')
    assert.deepEqual(calls, [])
    assert.equal(state.exists, true)
  })

  it('does not allow deleting imported sightings', async () => {
    const state = fakeDelete(null)
    assert.equal((await failure(owner))?.extensions.code, 'FORBIDDEN')
    assert.equal(state.exists, true)
  })

  it('returns FORBIDDEN when the report does not exist or is already deleted', async () => {
    fakeDelete()
    assert.equal((await failure(owner, '404'))?.extensions.code, 'FORBIDDEN')
    await run(mutation, { id: '1' }, owner)
    assert.equal((await failure(owner))?.extensions.code, 'FORBIDDEN')
  })

  for (const id of ['not-an-id', '1 OR 1=1', '-1', '0']) {
    it(`rejects invalid ID ${id} without querying the database`, async () => {
      fakeDelete()
      assert.equal((await failure(owner, id))?.extensions.code, 'FORBIDDEN')
      assert.deepEqual(calls, [])
    })
  }

  it('reports database failures without claiming the report was deleted', async () => {
    mock.method(pool, 'query', async () => {
      throw new Error('Database unavailable')
    })
    assert.equal(
      (await failure(owner))?.extensions.code,
      'INTERNAL_SERVER_ERROR',
    )
  })
})

describe('sighting edits', () => {
  const owner: User = {
    id: 41,
    createdAt: '2026-01-01T00:00:00.000Z',
  }
  const input = {
    datetime: '2024-03-10T21:15',
    city: 'oslo',
    state: null,
    country: 'no',
    shape: 'light',
    durationSeconds: 150,
    comments: '  Updated description.  ',
    latitude: 59.9,
    longitude: 10.7,
  }
  const mutation = `mutation ($id: ID!, $input: CreateSightingInput!) {
    updateSighting(id: $id, input: $input) { id city comments datePosted ownedByMe }
  }`
  const original = {
    ...sightingRow(1),
    createdByUserId: owner.id,
    userSubmitted: 1,
  }

  function fakeTransaction({ owned = true, failUpdate = false } = {}) {
    const state = { committed: false, rolledBack: false, released: false }
    mock.method(pool, 'getConnection', async () => ({
      beginTransaction: async () => {},
      query: async (sql: string, params: unknown[]) => {
        calls.push({ sql, params })
        if (sql.includes('FOR UPDATE'))
          return [owned ? [{ UFO_SIGHTING_ID: 1 }] : []]
        if (sql.startsWith('SELECT LOCATION_ID')) return [[]]
        if (sql.startsWith('INSERT INTO LOCATIONS')) return [{ insertId: 8 }]
        if (sql.startsWith('INSERT INTO SHAPES')) return [{ insertId: 9 }]
        if (sql.startsWith('UPDATE UFO_SIGHTINGS')) {
          if (failUpdate) throw new Error('Write failed')
          return [{ affectedRows: 1 }]
        }
        return [[{ ...original, ...input, comments: input.comments.trim() }]]
      },
      commit: async () => {
        state.committed = true
      },
      rollback: async () => {
        state.rolledBack = true
      },
      release: () => {
        state.released = true
      },
    }))
    return state
  }

  async function failure(user: User | null, editInput = input, id = '1') {
    const response = await server.executeOperation(
      { query: mutation, variables: { id, input: editInput } },
      { contextValue: { user } },
    )
    assert.equal(response.body.kind, 'single')
    if (response.body.kind !== 'single')
      throw new Error('Expected single response')
    return response.body.singleResult.errors?.[0]
  }

  it('updates only the owned report and preserves ownership and submission date', async () => {
    fakeDatabase([original])
    const state = fakeTransaction()
    const data = await run(mutation, { id: '1', input }, owner)
    assert.deepEqual(data.updateSighting, {
      id: '1',
      city: 'oslo',
      comments: 'Updated description.',
      datePosted: '2005-02-01T00:00:00',
      ownedByMe: true,
    })
    const lock = calls.find((call) => call.sql.includes('FOR UPDATE'))!
    assert.deepEqual(lock.params, ['1', owner.id])
    const update = calls.find((call) =>
      call.sql.startsWith('UPDATE UFO_SIGHTINGS'),
    )!
    assert.deepEqual(update.params.slice(-2), ['1', owner.id])
    assert.equal(update.params[4], 'Updated description.')
    assert.deepEqual(update.params.slice(1, 3), [8, 9])
    assert.doesNotMatch(
      update.sql.split('WHERE')[0],
      /DATE_POSTED|CREATED_BY_USER_ID|IS_USER_SUBMITTED/,
    )
    assert.equal(
      calls.some((call) => call.sql.startsWith('UPDATE LOCATIONS')),
      false,
    )
    assert.deepEqual(state, {
      committed: true,
      rolledBack: false,
      released: true,
    })
  })

  for (const scenario of [
    { name: 'another user', user: { ...owner, id: 42 }, rows: [original] },
    { name: 'no key', user: null, rows: [original] },
    {
      name: 'an imported report',
      user: owner,
      rows: [{ ...original, createdByUserId: null }],
    },
    { name: 'a missing report', user: owner, rows: [] },
  ]) {
    it(`rejects ${scenario.name} with FORBIDDEN without starting a write`, async () => {
      fakeDatabase(scenario.rows)
      mock.method(pool, 'getConnection', async () => {
        assert.fail('Forbidden edit must not start a transaction')
      })
      assert.equal((await failure(scenario.user))?.extensions.code, 'FORBIDDEN')
      assert.equal(
        calls.some((call) => /INSERT|UPDATE/.test(call.sql)),
        false,
      )
    })
  }

  it('returns the same field errors as creation for an owned report', async () => {
    fakeDatabase([original])
    const error = await failure(owner, { ...input, comments: '' })
    assert.equal(error?.extensions.code, 'BAD_USER_INPUT')
    assert.deepEqual(error?.extensions.fieldErrors, [
      { field: 'comments', message: 'comments is required.' },
    ])
  })

  it('rechecks ownership under a lock before writing any location or shape', async () => {
    fakeDatabase([original])
    const state = fakeTransaction({ owned: false })
    assert.equal((await failure(owner))?.extensions.code, 'FORBIDDEN')
    assert.equal(
      calls.some((call) => /^(INSERT|UPDATE)/.test(call.sql)),
      false,
    )
    assert.deepEqual(state, {
      committed: false,
      rolledBack: true,
      released: true,
    })
  })

  it('rolls back a failed edit and releases its connection', async () => {
    fakeDatabase([original])
    const state = fakeTransaction({ failUpdate: true })
    assert.equal(
      (await failure(owner))?.extensions.code,
      'INTERNAL_SERVER_ERROR',
    )
    assert.deepEqual(state, {
      committed: false,
      rolledBack: true,
      released: true,
    })
  })
})

describe('profile sightings', () => {
  const user: User = {
    id: 41,
    createdAt: '2026-01-01T00:00:00.000Z',
  }
  const profile = `query ($first: Int, $after: String) {
    me {
      id
      sightings(first: $first, after: $after) {
        totalCount
        pageInfo { hasNextPage endCursor }
        edges { node { id datePosted ownedByMe } }
      }
    }
  }`
  const countCall = () => calls.find((call) => call.sql.includes('COUNT(*)'))!

  // Two reports submitted in the same second, then an older one.
  const rows = [
    {
      ...sightingRow(3),
      createdByUserId: '41',
      datePosted: '2026-11-09 12:00:00',
    },
    {
      ...sightingRow(2),
      createdByUserId: 41,
      datePosted: '2026-11-09 12:00:00',
    },
    {
      ...sightingRow(1),
      createdByUserId: 41,
      datePosted: '2026-11-08 12:00:00',
    },
  ]

  it('returns null without querying sightings when no user is authenticated', async () => {
    fakeDatabase([])
    assert.deepEqual(await run(profile), { me: null })
    assert.deepEqual(calls, [])
  })

  it('returns an empty page for a user with no submitted sightings', async () => {
    fakeDatabase([])
    assert.deepEqual(await run(profile, undefined, user), {
      me: {
        id: '41',
        sightings: {
          totalCount: 0,
          pageInfo: { hasNextPage: false, endCursor: null },
          edges: [],
        },
      },
    })
  })

  it("selects a bounded page of only the current user's sightings, newest submitted first", async () => {
    fakeDatabase(rows)
    const data = await run(profile, { first: 2 }, user)
    assert.deepEqual(
      data.me.sightings.edges.map((edge: { node: unknown }) => edge.node),
      [
        { id: '3', datePosted: '2026-11-09T12:00:00', ownedByMe: true },
        { id: '2', datePosted: '2026-11-09T12:00:00', ownedByMe: true },
      ],
    )
    assert.equal(data.me.sightings.pageInfo.hasNextPage, true)
    assert.equal(data.me.sightings.totalCount, 3)

    assert.match(listCall().sql, /WHERE s\.CREATED_BY_USER_ID = \?/)
    assert.match(
      listCall().sql,
      /ORDER BY s\.DATE_POSTED DESC, s\.UFO_SIGHTING_ID DESC/,
    )
    // One extra row tells whether there is a next page.
    assert.deepEqual(listCall().params, [41, 3])
    assert.deepEqual(countCall().params, [41])
  })

  it('ends on the last page', async () => {
    fakeDatabase(rows)
    const data = await run(profile, { first: 3 }, user)
    assert.equal(data.me.sightings.edges.length, 3)
    assert.equal(data.me.sightings.pageInfo.hasNextPage, false)
  })

  it('continues after the submission date and id of the last report', async () => {
    fakeDatabase(rows)
    const page = await run(profile, { first: 2 }, user)
    calls = []
    await run(
      profile,
      { first: 2, after: page.me.sightings.pageInfo.endCursor },
      user,
    )
    // The id tells the two reports from the same second apart, so the next
    // page starts after report 2 without repeating or skipping either.
    assert.ok(
      listCall().sql.includes(
        '(s.DATE_POSTED < ? OR (s.DATE_POSTED = ? AND s.UFO_SIGHTING_ID < ?))',
      ),
    )
    assert.deepEqual(listCall().params, [
      41,
      '2026-11-09 12:00:00',
      '2026-11-09 12:00:00',
      2,
      3,
    ])
    // The count covers every page, so it ignores the cursor.
    assert.deepEqual(countCall().params, [41])
  })

  it('pages 20 by default and at most 100', async () => {
    fakeDatabase([])
    await run(profile, undefined, user)
    await run(profile, { first: 500 }, user)
    await run(profile, { first: 0 }, user)
    assert.deepEqual(
      calls
        .filter((call) => !call.sql.includes('COUNT(*)'))
        .map((call) => call.params.at(-1)),
      [21, 101, 2],
    )
  })

  it('rejects an invalid cursor without querying the database', async () => {
    fakeDatabase(rows)
    const response = await server.executeOperation(
      { query: profile, variables: { after: 'not a cursor' } },
      { contextValue: { user } },
    )
    assert.equal(response.body.kind, 'single')
    if (response.body.kind !== 'single') return
    assert.equal(
      response.body.singleResult.errors?.[0].extensions?.code,
      'BAD_USER_INPUT',
    )
    assert.deepEqual(calls, [])
  })

  it("uses the context user rather than another user's ID", async () => {
    mock.method(pool, 'query', async (sql: string, params: unknown[]) => {
      calls.push({ sql, params })
      if (sql.includes('COUNT(*)')) return [[{ total: 1 }]]
      return [
        [{ ...sightingRow(Number(params[0])), createdByUserId: params[0] }],
      ]
    })
    const first = await run(profile, undefined, user)
    const second = await run(profile, undefined, { ...user, id: 42 })
    assert.equal(first.me.sightings.edges[0].node.id, '41')
    assert.equal(second.me.sightings.edges[0].node.id, '42')
    assert.deepEqual(
      calls.map((call) => call.params[0]),
      [41, 41, 42, 42],
    )
  })
})

describe('sighting ownership', () => {
  const owner: User = {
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
    createSighting(input: $input) { id ownedByMe }
  }`

  for (const scenario of [
    { label: 'owner', user: owner, createdByUserId: '41', expected: true },
    {
      label: 'another user',
      user: { ...owner, id: 42 },
      createdByUserId: 41,
      expected: false,
    },
    { label: 'no user key', user: null, createdByUserId: 41, expected: false },
    {
      label: 'an imported report',
      user: owner,
      createdByUserId: null,
      expected: false,
    },
  ]) {
    it(`returns correct ownership in list and detail for ${scenario.label}`, async () => {
      fakeDatabase([
        { ...sightingRow(1), createdByUserId: scenario.createdByUserId },
      ])
      const data = await run(
        `{
        sighting(id: "1") { ownedByMe }
        sightings { edges { node { ownedByMe } } }
      }`,
        undefined,
        scenario.user,
      )
      assert.equal(data.sighting.ownedByMe, scenario.expected)
      assert.equal(data.sightings.edges[0].node.ownedByMe, scenario.expected)
      assert.ok(
        listCall().sql.includes('s.CREATED_BY_USER_ID AS createdByUserId'),
      )
    })
  }

  it('inserts the current user ID and returns an owned report', async () => {
    let committed = false
    let released = false
    mock.method(pool, 'getConnection', async () => ({
      beginTransaction: async () => {},
      query: async (sql: string, params: unknown[]) => {
        calls.push({ sql, params })
        if (sql.startsWith('SELECT LOCATION_ID')) return [[{ LOCATION_ID: 7 }]]
        if (sql.startsWith('INSERT INTO SHAPES')) return [{ insertId: 3 }]
        if (sql.startsWith('INSERT INTO UFO_SIGHTINGS'))
          return [{ insertId: 50 }]
        return [
          [{ ...sightingRow(50), userSubmitted: 1, createdByUserId: owner.id }],
        ]
      },
      commit: async () => {
        committed = true
      },
      rollback: async () => {
        assert.fail('Valid submission should not roll back')
      },
      release: () => {
        released = true
      },
    }))
    const data = await run(create, { input }, owner)
    assert.deepEqual(data.createSighting, { id: '50', ownedByMe: true })
    const insert = calls.find((call) =>
      call.sql.startsWith('INSERT INTO UFO_SIGHTINGS'),
    )!
    assert.ok(insert.sql.includes('CREATED_BY_USER_ID'))
    assert.equal(insert.params.at(-1), owner.id)
    assert.ok(committed)
    assert.ok(released)
  })

  it('rejects submission with no context user before accessing the database', async () => {
    let accessedDatabase = false
    mock.method(pool, 'getConnection', async () => {
      accessedDatabase = true
      assert.fail('Unauthenticated submission must not access the database')
    })
    const response = await server.executeOperation(
      { query: create, variables: { input } },
      { contextValue: { user: null } },
    )
    assert.equal(response.body.kind, 'single')
    if (response.body.kind !== 'single') return
    assert.equal(
      response.body.singleResult.errors?.[0].extensions.code,
      'UNAUTHENTICATED',
    )
    assert.equal(accessedDatabase, false)
  })

  it('still validates authenticated submissions before inserting', async () => {
    const response = await server.executeOperation(
      { query: create, variables: { input: { ...input, comments: '' } } },
      { contextValue: { user: owner } },
    )
    assert.equal(response.body.kind, 'single')
    if (response.body.kind !== 'single') return
    assert.equal(
      response.body.singleResult.errors?.[0].extensions.code,
      'BAD_USER_INPUT',
    )
    assert.deepEqual(
      response.body.singleResult.errors?.[0].extensions.fieldErrors,
      [{ field: 'comments', message: 'comments is required.' }],
    )
    assert.equal(calls.length, 0)
  })
})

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
    mock.method(pool, 'getConnection', async () => ({
      beginTransaction: async () => {},
      query: async (sql: string) => {
        if (sql.startsWith('SELECT LOCATION_ID')) return [[{ LOCATION_ID: 7 }]]
        if (sql.startsWith('INSERT INTO SHAPES')) return [{ insertId: 3 }]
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

describe('filter options', () => {
  const options = [
    {
      field: 'shapes',
      column: 'NAME',
      table: 'SHAPES',
      values: ['circle', 'light', 'triangle'],
    },
    {
      field: 'countries',
      column: 'COUNTRY',
      table: 'LOCATIONS',
      values: ['ca', 'fr', 'jp', 'no', 'nz', 'us'],
    },
  ]

  for (const { field, column, table, values } of options) {
    it(`returns ${field} selected distinctly, without nulls and sorted by the database`, async () => {
      fakeDatabase(values.map((value) => ({ value })))
      const data = await run(`{ ${field} }`)

      assert.deepEqual(data[field], values)
      assert.equal(calls.length, 1)
      assert.equal(
        calls[0].sql,
        `SELECT DISTINCT ${column} AS value FROM ${table} WHERE ${column} IS NOT NULL ORDER BY ${column} ASC`,
      )
      assert.deepEqual(calls[0].params, [])
    })

    it(`returns an empty list when no ${field} exist`, async () => {
      fakeDatabase([])
      const data = await run(`{ ${field} }`)

      assert.deepEqual(data[field], [])
    })
  }
})

describe('sightings search', () => {
  it('does not join the other dimension for unfiltered facet counts', async () => {
    fakeDatabase([])
    await run(SIGHTINGS)
    const shape = calls.find((call) => call.sql.includes('GROUP BY sh.NAME'))!
    const country = calls.find((call) =>
      call.sql.includes('GROUP BY l.COUNTRY'),
    )!
    assert.doesNotMatch(shape.sql, /JOIN LOCATIONS/)
    assert.doesNotMatch(country.sql, /JOIN SHAPES/)
  })

  it('keeps dimension joins needed by facet filters', async () => {
    fakeDatabase([])
    await run(`{
      sightings(filter: { state: "ca", shape: ["light"] }) { totalCount }
    }`)
    const shape = calls.find((call) => call.sql.includes('GROUP BY sh.NAME'))!
    const country = calls.find((call) =>
      call.sql.includes('GROUP BY l.COUNTRY'),
    )!
    assert.match(shape.sql, /JOIN LOCATIONS/)
    assert.match(shape.sql, /l\.STATE = \?/)
    assert.match(country.sql, /JOIN SHAPES/)
    assert.match(country.sql, /sh\.NAME IN \(\?\)/)
  })

  it('caches facet counts from the first page for later pages and repeat requests', async () => {
    fakeDatabase([sightingRow(1), sightingRow(2)], 2, {
      shapes: [{ value: 'light', count: 7 }],
      countries: [{ value: 'no', count: 8 }],
    })
    const query = `query ($filter: SightingFilter, $first: Int, $after: String) {
      sightings(filter: $filter, first: $first, after: $after) {
        edges { cursor node { id } }
        pageInfo { endCursor }
        totalCount
        shapeCounts { value count }
        countryCounts { value count }
      }
    }`
    const variables = {
      filter: { shape: ['light'], country: ['no'] },
      first: 1,
    }

    const firstPage = await run(query, variables)
    assert.deepEqual(firstPage.sightings.shapeCounts, [
      { value: 'light', count: 7 },
    ])
    assert.deepEqual(firstPage.sightings.countryCounts, [
      { value: 'no', count: 8 },
    ])
    assert.equal(
      calls.filter((call) => call.sql.includes('GROUP BY')).length,
      2,
    )

    calls = []
    const nextPage = await run(query, {
      ...variables,
      after: firstPage.sightings.pageInfo.endCursor,
    })
    assert.deepEqual(
      nextPage.sightings.shapeCounts,
      firstPage.sightings.shapeCounts,
    )
    assert.deepEqual(
      nextPage.sightings.countryCounts,
      firstPage.sightings.countryCounts,
    )
    assert.equal(
      calls.some((call) => call.sql.includes('GROUP BY')),
      false,
    )

    calls = []
    await run(query, variables)
    assert.equal(
      calls.some((call) => call.sql.includes('GROUP BY')),
      false,
    )
  })

  it('accepts multiple shape and country filters and returns self-excluding counts', async () => {
    fakeDatabase([sightingRow(1)], 1, {
      shapes: [
        { value: 'light', count: 7 },
        { value: 'triangle', count: 4 },
      ],
      countries: [
        { value: 'no', count: 8 },
        { value: 'us', count: 3 },
      ],
    })
    const data = await run(
      `query ($filter: SightingFilter) {
        sightings(search: "bright", filter: $filter) {
          shapeCounts { value count }
          countryCounts { value count }
        }
      }`,
      {
        filter: {
          shape: ['light', 'triangle'],
          country: ['no', 'us'],
          dateFrom: '2000-01-01',
        },
      },
    )

    assert.deepEqual(data.sightings.shapeCounts, [
      { value: 'light', count: 7 },
      { value: 'triangle', count: 4 },
    ])
    assert.deepEqual(data.sightings.countryCounts, [
      { value: 'no', count: 8 },
      { value: 'us', count: 3 },
    ])

    const shapeFacet = calls.find((call) =>
      call.sql.includes('GROUP BY sh.NAME'),
    )!
    assert.doesNotMatch(shapeFacet.sql, /sh\.NAME IN/)
    assert.match(shapeFacet.sql, /l\.COUNTRY IN \(\?, \?\)/)
    assert.deepEqual(shapeFacet.params, ['+bright', 'no', 'us', '2000-01-01'])

    const countryFacet = calls.find((call) =>
      call.sql.includes('GROUP BY l.COUNTRY'),
    )!
    assert.doesNotMatch(countryFacet.sql, /l\.COUNTRY IN/)
    assert.match(countryFacet.sql, /sh\.NAME IN \(\?, \?\)/)
    assert.deepEqual(countryFacet.params, [
      '+bright',
      'light',
      'triangle',
      '2000-01-01',
    ])

    const list = listCall()
    assert.match(list.sql, /sh\.NAME IN \(\?, \?\)/)
    assert.match(list.sql, /l\.COUNTRY IN \(\?, \?\)/)
  })

  it('filters enriched New Zealand sightings in both results and counts', async () => {
    fakeDatabase([{ ...sightingRow(1), city: 'gisborne', country: 'nz' }])
    const data = await run(`{
      sightings(filter: { country: "nz" }) {
        totalCount edges { node { city country } }
      }
    }`)

    assert.equal(data.sightings.totalCount, 1)
    assert.deepEqual(data.sightings.edges[0].node, {
      city: 'gisborne',
      country: 'nz',
    })
    const listingCalls = calls.filter((call) => !call.sql.includes('GROUP BY'))
    assert.equal(listingCalls.length, 2)
    for (const call of listingCalls) {
      assert.ok(call.sql.includes('l.COUNTRY IN (?)'))
      assert.ok(call.params.includes('nz'))
    }
  })

  it('finds every word in the comments with one lookup', async () => {
    fakeDatabase([])
    await run(SIGHTINGS, { search: '  Bright LIGHT ' })

    const { sql, params } = listCall()
    assert.ok(sql.includes('matches ON matches.id = s.UFO_SIGHTING_ID'))
    assert.equal(params[0], '+bright +light')
    // "light" is also a shape, so sightings of that shape with "bright" in
    // the comments match too.
    assert.ok(
      sql.includes(
        'WHERE (s.SHAPE_ID IN (?)) AND (MATCH(s.COMMENTS) AGAINST (? IN BOOLEAN MODE))',
      ),
    )
    assert.deepEqual(params.slice(1, 3), [1, '+bright'])
  })

  it('matches places by id, without searching the locations table', async () => {
    fakeDatabase([])
    await run(SIGHTINGS, { search: 'oslo norway' })

    const { sql, params } = listCall()
    assert.ok(sql.includes('s.LOCATION_ID IN (?)'))
    assert.ok(!sql.includes('FROM LOCATIONS'))
    assert.ok(!sql.includes('LIKE'))
    // Oslo is place 1, and "norway" is its country.
    assert.deepEqual(params, [
      '+oslo +norway',
      1,
      1,
      '+norway',
      1,
      1,
      '+oslo',
      21,
    ])
  })

  for (const [search, place] of [
    ['york', 2],
    ['louis', 3],
    ['canada', 4],
    ['ny', 2],
    ['united', 2],
  ] as const) {
    it(`matches "${search}" in the city, state or country`, async () => {
      fakeDatabase([])
      await run(SIGHTINGS, { search })
      assert.ok(listCall().params.includes(place))
    })
  }

  it('loads the places once, not for every search', async () => {
    fakeDatabase([])
    placeLoads = 0
    await run(SIGHTINGS, { search: 'oslo' })
    await run(SIGHTINGS, { search: 'york' })
    assert.equal(placeLoads, 1)
  })

  it('uses the same search in the count', async () => {
    fakeDatabase([])
    await run(SIGHTINGS, { search: 'light' })

    const count = calls.find((call) => call.sql.includes('COUNT(*)'))!
    assert.ok(count.sql.includes('MATCH(s.COMMENTS)'))
    // The last param is the count limit.
    assert.deepEqual(count.params, ['+light', 1, 10001])
  })

  it('finds a page by reading in date order when many sightings match', async () => {
    fakeDatabase([], 20000)
    await run(SIGHTINGS, { search: 'light' })

    const { sql, params } = listCall()
    assert.ok(
      sql.includes(
        'WHERE ((s.SHAPE_ID IN (?)) OR MATCH(s.COMMENTS) AGAINST (? IN BOOLEAN MODE))',
      ),
    )
    assert.ok(!sql.includes('UNION'))
    assert.deepEqual(params, [1, '+light', 21])
  })

  it('uses the indexes when few match or the sort is not by date', async () => {
    fakeDatabase([], 500)
    await run(SIGHTINGS, { search: 'light' })
    assert.ok(listCall().sql.includes('UNION'))

    calls = []
    mock.restoreAll()
    fakeDatabase([], 20000)
    await run(SIGHTINGS, { search: 'light', sort: 'CITY_ASC' })
    assert.ok(listCall().sql.includes('UNION'))
  })

  // The DATE_POSTED index gives this order, like the date index does for
  // the sighting date.
  it('reads in submission order when many match and the sort is by submission', async () => {
    fakeDatabase([], 20000)
    await run(SIGHTINGS, { search: 'light', sort: 'POSTED_DESC' })

    const { sql } = listCall()
    assert.ok(!sql.includes('UNION'))
    assert.ok(sql.includes('ORDER BY s.DATE_POSTED DESC'))
  })

  it('keeps only letters and digits, so operators are text', async () => {
    fakeDatabase([])
    await run(SIGHTINGS, { search: 'bright -light* "Tromsø" 100%_' })

    assert.equal(listCall().params[0], '+bright +light +tromsø +100')
  })

  it('puts the search params before the cursor and the limit', async () => {
    fakeDatabase([sightingRow(1), sightingRow(2)])
    const first = await run(SIGHTINGS, { search: 'light', first: 1 })

    calls = []
    await run(SIGHTINGS, {
      search: 'light',
      first: 1,
      after: first.sightings.pageInfo.endCursor,
    })

    // The search join comes first in the SQL, then the cursor, then LIMIT.
    assert.deepEqual(listCall().params, [
      '+light',
      1,
      '2005-01-01 00:30:00',
      '2005-01-01 00:30:00',
      1,
      2,
    ])
  })

  it('leaves out filler words, and comments for words the index lacks', async () => {
    fakeDatabase([])
    await run(SIGHTINGS, { search: 'the ufo in NY' })

    // "ny" is too short for the comments, so it must be the state, and
    // "ufo" must then be in the comments.
    const { sql, params } = listCall()
    assert.ok(
      sql.includes(
        'WHERE (s.LOCATION_ID IN (?)) AND (MATCH(s.COMMENTS) AGAINST (? IN BOOLEAN MODE))',
      ),
    )
    assert.deepEqual(params, [2, '+ufo', 21])
  })

  it('searches filler words when the search is nothing else', async () => {
    fakeDatabase([])
    await run(SIGHTINGS, { search: 'on' })

    // Peterborough is in the province ON.
    assert.deepEqual(listCall().params, [4, 21])
  })

  it('finds nothing when a word matches nothing', async () => {
    fakeDatabase([])
    await run(SIGHTINGS, { search: 'oslo qq' })

    const { sql } = listCall()
    assert.ok(sql.includes('JOIN (SELECT NULL AS id) matches'))
  })

  describe('suggestion', () => {
    const SUGGESTION = `
      query ($search: String) {
        sightings(search: $search) { totalCount suggestion }
      }`

    // Nothing matches, except searches for Oslo (place 1).
    function fakeOnlyOslo() {
      mock.method(pool, 'query', (sql: string, params: unknown[] = []) => {
        const places = fakePlaces(sql)
        if (places) return places
        calls.push({ sql, params })
        if (sql.includes('SELECT COUNT(*) AS total FROM'))
          return Promise.resolve([[{ total: params.includes(1) ? 3 : 0 }]])
        return Promise.resolve([[]])
      })
    }

    for (const [search, suggestion] of [
      ['osllo', 'oslo'],
      ['olso', 'oslo'],
      ['OSLO', null],
      ['fireball osllo', 'fireball oslo'],
    ] as const) {
      it(`suggests ${suggestion ?? 'nothing'} for "${search}"`, async () => {
        fakeOnlyOslo()
        const data = await run(SUGGESTION, { search })
        assert.equal(data.sightings.suggestion, suggestion)
      })
    }

    it('does not suggest a search that finds nothing either', async () => {
      fakeDatabase([])
      const data = await run(SUGGESTION, { search: 'osllo' })
      assert.equal(data.sightings.suggestion, null)
    })

    it('does not look for a suggestion when the search found something', async () => {
      fakeDatabase([], 3)
      const data = await run(SUGGESTION, { search: 'osllo' })
      assert.equal(data.sightings.suggestion, null)
      const counts = calls.filter((call) =>
        call.sql.includes('COUNT(*) AS total'),
      )
      assert.equal(counts.length, 1)
    })

    it('does not guess from words shorter than four letters', async () => {
      fakeOnlyOslo()
      const data = await run(SUGGESTION, { search: 'osl' })
      assert.equal(data.sightings.suggestion, null)
    })
  })

  it('does not filter when the search has no letters or digits', async () => {
    fakeDatabase([])
    await run(SIGHTINGS, { search: '%%' })

    assert.doesNotMatch(listCall().sql, /WHERE/)
  })

  it('does not filter when the search is empty or blank', async () => {
    fakeDatabase([])
    await run(SIGHTINGS, { search: '   ' })

    assert.doesNotMatch(listCall().sql, /WHERE/)
  })
})

describe('sightings sort', () => {
  const orders = {
    DATE_DESC: 's.SIGHTING_DATETIME DESC, s.UFO_SIGHTING_ID DESC',
    DATE_ASC: 's.SIGHTING_DATETIME ASC, s.UFO_SIGHTING_ID ASC',
    POSTED_DESC: 's.DATE_POSTED DESC, s.UFO_SIGHTING_ID DESC',
    CITY_ASC: "NULLIF(l.CITY, '') IS NULL, l.CITY ASC, s.UFO_SIGHTING_ID ASC",
    SHAPE_ASC:
      "NULLIF(sh.NAME, '') IS NULL, sh.NAME ASC, s.UFO_SIGHTING_ID ASC",
  }

  for (const [sort, clause] of Object.entries(orders)) {
    it(`orders by ${sort} in the database`, async () => {
      fakeDatabase([])
      await run(SIGHTINGS, { sort })

      assert.ok(listCall().sql.includes(`ORDER BY ${clause} LIMIT ?`))
      assert.ok(!listCall().sql.includes('OFFSET'))
    })
  }

  for (const [sort, unusedTable] of [
    ['CITY_ASC', 'SHAPES'],
    ['SHAPE_ASC', 'LOCATIONS'],
  ]) {
    it(`limits IDs before hydrating joined rows (${sort})`, async () => {
      fakeDatabase([])
      await run(SIGHTINGS, { sort, first: 7 })
      const { sql, params } = listCall()
      const inner = sql.slice(
        sql.indexOf('JOIN (SELECT'),
        sql.indexOf(') page'),
      )
      assert.match(inner, /SELECT s\.UFO_SIGHTING_ID AS id/)
      assert.match(inner, /LIMIT \?$/)
      assert.doesNotMatch(inner, new RegExp(`JOIN ${unusedTable}`))
      assert.doesNotMatch(inner, /s\.COMMENTS/)
      assert.equal(sql.match(/ORDER BY/g)?.length, 2)
      assert.deepEqual(params, [8])
    })
  }

  it('keeps both dimension filters inside the limited ID selection', async () => {
    fakeDatabase([])
    await run(`{
      sightings(sort: CITY_ASC, filter: { shape: ["light"], country: ["no"] }) {
        totalCount
      }
    }`)
    const { sql, params } = listCall()
    const inner = sql.slice(sql.indexOf('JOIN (SELECT'), sql.indexOf(') page'))
    assert.match(inner, /JOIN SHAPES/)
    assert.match(inner, /JOIN LOCATIONS/)
    assert.match(inner, /sh\.NAME IN \(\?\)/)
    assert.match(inner, /l\.COUNTRY IN \(\?\)/)
    assert.deepEqual(params, ['light', 'no', 21])
  })

  it('sorts newest first by default', async () => {
    fakeDatabase([])
    await run(SIGHTINGS)

    assert.ok(listCall().sql.includes('ORDER BY s.SIGHTING_DATETIME DESC'))
  })
})

describe('sightings pagination', () => {
  it('returns a page with the total across all pages', async () => {
    // The query asks for one row more than the page, to see if there is
    // a next page.
    fakeDatabase([sightingRow(1), sightingRow(2), sightingRow(3)], 5)
    const { sightings } = await run(SIGHTINGS, { first: 2 })

    assert.equal(sightings.totalCount, 5)
    assert.deepEqual(
      sightings.edges.map((edge: { node: { id: string } }) => edge.node.id),
      ['1', '2'],
    )
    assert.equal(sightings.pageInfo.hasNextPage, true)
    assert.equal(sightings.pageInfo.endCursor, sightings.edges[1].cursor)
  })

  it('continues after the last row and ends on the last page', async () => {
    fakeDatabase([sightingRow(1), sightingRow(2), sightingRow(3)], 3)
    const first = await run(SIGHTINGS, { first: 2 })

    calls = []
    mock.restoreAll()
    fakeDatabase([sightingRow(3)], 3)
    const { sightings } = await run(SIGHTINGS, {
      first: 2,
      after: first.sightings.pageInfo.endCursor,
    })

    // Newest first, so the next page has older rows, or the same time and
    // a lower id. The date and id are those of row 2, the last one shown.
    assert.ok(
      listCall().sql.includes(
        '(s.SIGHTING_DATETIME < ? OR (s.SIGHTING_DATETIME = ? AND s.UFO_SIGHTING_ID < ?))',
      ),
    )
    assert.deepEqual(listCall().params, [
      '2005-01-01 00:30:00',
      '2005-01-01 00:30:00',
      2,
      3,
    ])
    assert.equal(sightings.pageInfo.hasNextPage, false)
  })

  it('stops counting at 10000 and says there are more', async () => {
    const TOTALS = '{ sightings { totalCount totalCountCapped } }'
    fakeDatabase([], 10001) // the count asks for one more than the limit
    const many = await run(TOTALS)
    calls = []
    mock.restoreAll()
    fakeDatabase([], 10000)
    const exact = await run(TOTALS)

    assert.deepEqual(many.sightings, {
      totalCount: 10000,
      totalCountCapped: true,
    })
    assert.deepEqual(exact.sightings, {
      totalCount: 10000,
      totalCountCapped: false,
    })
  })

  for (const total of [0, 3, 10000, 10001]) {
    it(`keeps the first count across later pages without recounting (${total})`, async () => {
      fakeDatabase([sightingRow(1), sightingRow(2)], total)
      const first = await run(SIGHTINGS, { search: 'light', first: 1 })
      let sightings = first.sightings
      const count = calls.find((call) => call.sql.includes('SELECT COUNT(*)'))!
      assert.deepEqual(count.params, ['+light', 1, 10001])

      for (const rows of [[sightingRow(2), sightingRow(3)], []]) {
        const after = sightings.edges[0].cursor
        calls = []
        mock.restoreAll()
        fakeDatabase(rows, total > 10000 ? 3 : 10001)
        const next = await run(SIGHTINGS, {
          search: 'light',
          first: 1,
          after,
        })
        sightings = next.sightings

        assert.equal(calls.length, 1)
        assert.ok(!calls[0].sql.includes('COUNT(*)'))
        assert.equal(sightings.totalCount, Math.min(total, 10000))
        assert.equal(sightings.totalCountCapped, total > 10000)
        assert.equal(calls[0].sql.includes('JOIN (SELECT'), total <= 10000)
      }
      assert.equal(sightings.pageInfo.hasNextPage, false)
      assert.equal(sightings.pageInfo.endCursor, null)
    })
  }

  it('counts once for a legacy cursor and upgrades the returned cursors', async () => {
    const after = Buffer.from(
      JSON.stringify({
        sort: 'DATE_DESC',
        value: sightingRow(1).datetime,
        id: 1,
      }),
    ).toString('base64')
    fakeDatabase([sightingRow(2), sightingRow(3)], 5)
    const first = await run(SIGHTINGS, { first: 1, after })
    assert.equal(first.sightings.totalCount, 5)
    assert.equal(
      calls.filter((call) => call.sql.includes('SELECT COUNT(*)')).length,
      1,
    )

    calls = []
    const next = await run(SIGHTINGS, {
      first: 1,
      after: first.sightings.pageInfo.endCursor,
    })
    assert.equal(calls.length, 1)
    assert.equal(next.sightings.totalCount, 5)
    assert.equal(next.sightings.totalCountCapped, false)
  })

  it('keeps the page size between 1 and 100', async () => {
    fakeDatabase([])
    await run(SIGHTINGS, { first: 500 })
    await run(SIGHTINGS, { first: 0 })

    // One row more than the page, to see if there is a next page.
    const limits = calls
      .filter((call) => !call.sql.includes('COUNT(*)'))
      .map((call) => call.params.at(-1))
    assert.deepEqual(limits, [101, 2])
  })

  it('converts rows to the API shape', async () => {
    fakeDatabase([sightingRow(7)])
    const { sightings } = await run(`{
      sightings { edges { node { id datetime userSubmitted } } }
    }`)

    assert.deepEqual(sightings.edges[0].node, {
      id: '7',
      datetime: '2005-01-01T00:30:00',
      userSubmitted: false,
    })
  })

  it('says whether the location is uncertain, and not for a missing place', async () => {
    fakeDatabase([
      { ...sightingRow(7), locationUncertain: 1 },
      { ...sightingRow(8), locationUncertain: 0 },
      // No location row, so the LEFT JOIN gives NULL.
      { ...sightingRow(9), locationUncertain: null },
    ])
    const { sightings } = await run(`{
      sightings { edges { node { locationUncertain } } }
    }`)

    assert.deepEqual(
      sightings.edges.map(
        (edge: { node: { locationUncertain: boolean } }) =>
          edge.node.locationUncertain,
      ),
      [true, false, false],
    )
  })
})

describe('sightings cursor', () => {
  it('accepts count-snapshot cursors issued before ID-first paging', async () => {
    fakeDatabase([sightingRow(3)], 999)
    const queryKey = createHash('sha256')
      .update(JSON.stringify([null, { conditions: [], params: [] }]))
      .digest('hex')
    const after = Buffer.from(
      JSON.stringify({
        sort: 'CITY_ASC',
        value: 'Trondheim',
        id: 2,
        total: 5,
        queryKey,
      }),
    ).toString('base64')
    const result = await run(SIGHTINGS, { sort: 'CITY_ASC', first: 1, after })
    assert.equal(result.sightings.totalCount, 5)
    assert.deepEqual(result.sightings.edges[0].node, { id: '3' })
    assert.equal(
      calls.some((call) => call.sql.includes('COUNT(*) AS total')),
      false,
    )
  })

  it('rejects count snapshots from another search or filter before querying', async () => {
    fakeDatabase([sightingRow(1), sightingRow(2)])
    const first = await run(SIGHTINGS, { search: 'light', first: 1 })
    calls = []
    const query = `query ($search: String, $filter: SightingFilter, $after: String) {
      sightings(search: $search, filter: $filter, after: $after) { totalCount }
    }`
    for (const variables of [
      { search: 'ball' },
      { search: 'light', filter: { country: ['no'] } },
    ]) {
      const response = await server.executeOperation({
        query,
        variables: { ...variables, after: first.sightings.pageInfo.endCursor },
      })
      assert.equal(response.body.kind, 'single')
      assert.equal(
        response.body.singleResult.errors?.[0]?.extensions?.code,
        'BAD_USER_INPUT',
      )
    }
    assert.equal(calls.length, 0)
  })

  it('rejects malformed count snapshots before querying', async () => {
    fakeDatabase([sightingRow(1), sightingRow(2)])
    const first = await run(SIGHTINGS, { first: 1 })
    const cursor = JSON.parse(
      Buffer.from(first.sightings.pageInfo.endCursor, 'base64').toString(),
    )
    calls = []
    for (const count of [
      { total: -1 },
      { total: 10002 },
      { total: 1.5 },
      { total: '3' },
      { total: null },
      { queryKey: null },
    ]) {
      const after = Buffer.from(
        JSON.stringify({ ...cursor, ...count }),
      ).toString('base64')
      const response = await server.executeOperation({
        query: SIGHTINGS,
        variables: { after },
      })
      assert.equal(response.body.kind, 'single')
      assert.equal(
        response.body.singleResult.errors?.[0]?.extensions?.code,
        'BAD_USER_INPUT',
      )
    }
    assert.equal(calls.length, 0)
  })

  /**
   * Loads a one-row page with `row` as its last row, then asks for the
   * next page with that page's cursor, and returns the second list query.
   */
  async function nextPageCall(sort: string, row: Record<string, unknown>) {
    fakeDatabase([row, sightingRow(99)])
    const first = await run(SIGHTINGS, { sort, first: 1 })

    calls = []
    await run(SIGHTINGS, {
      sort,
      first: 1,
      after: first.sightings.pageInfo.endCursor,
    })
    return listCall()
  }

  // Row 2 is the last row shown, and the last param is the LIMIT.
  const seeks = {
    DATE_DESC: {
      condition:
        '(s.SIGHTING_DATETIME < ? OR (s.SIGHTING_DATETIME = ? AND s.UFO_SIGHTING_ID < ?))',
      params: ['2005-01-01 00:30:00', '2005-01-01 00:30:00', 2, 2],
    },
    DATE_ASC: {
      condition:
        '(s.SIGHTING_DATETIME > ? OR (s.SIGHTING_DATETIME = ? AND s.UFO_SIGHTING_ID > ?))',
      params: ['2005-01-01 00:30:00', '2005-01-01 00:30:00', 2, 2],
    },
    // Pages on the submission date, not the date it was seen.
    POSTED_DESC: {
      condition:
        '(s.DATE_POSTED < ? OR (s.DATE_POSTED = ? AND s.UFO_SIGHTING_ID < ?))',
      params: ['2005-02-01 00:00:00', '2005-02-01 00:00:00', 2, 2],
    },
    // Rows without a value come last, so they are always after the cursor.
    CITY_ASC: {
      condition:
        "(NULLIF(l.CITY, '') IS NULL OR l.CITY > ? OR (l.CITY = ? AND s.UFO_SIGHTING_ID > ?))",
      params: ['Trondheim', 'Trondheim', 2, 2],
    },
    SHAPE_ASC: {
      condition:
        "(NULLIF(sh.NAME, '') IS NULL OR sh.NAME > ? OR (sh.NAME = ? AND s.UFO_SIGHTING_ID > ?))",
      params: ['light', 'light', 2, 2],
    },
  }

  for (const [sort, { condition, params }] of Object.entries(seeks)) {
    it(`continues after the last row's value and id (${sort})`, async () => {
      const call = await nextPageCall(sort, sightingRow(2))

      assert.ok(call.sql.includes(condition))
      assert.deepEqual(call.params, params)
    })
  }

  it('continues among the rows without a value once it reaches them', async () => {
    const city = await nextPageCall('CITY_ASC', {
      ...sightingRow(2),
      city: null,
    })
    const shape = await nextPageCall('SHAPE_ASC', {
      ...sightingRow(2),
      shape: '',
    })

    assert.ok(
      city.sql.includes(
        "(NULLIF(l.CITY, '') IS NULL AND s.UFO_SIGHTING_ID > ?)",
      ),
    )
    assert.ok(
      shape.sql.includes(
        "(NULLIF(sh.NAME, '') IS NULL AND s.UFO_SIGHTING_ID > ?)",
      ),
    )
    assert.deepEqual(city.params, [2, 2])
  })

  it('rejects a broken cursor or one from another sort', async () => {
    fakeDatabase([sightingRow(1), sightingRow(2)])
    const byCity = await run(SIGHTINGS, { sort: 'CITY_ASC', first: 1 })
    calls = []

    for (const after of ['not a cursor', byCity.sightings.pageInfo.endCursor]) {
      const response = await server.executeOperation({
        query: SIGHTINGS,
        variables: { sort: 'DATE_DESC', after },
      })
      assert.equal(response.body.kind, 'single')
      const [error] = response.body.singleResult.errors ?? []
      assert.equal(error?.extensions?.code, 'BAD_USER_INPUT')
    }
    // Rejected before asking the database.
    assert.equal(calls.length, 0)
  })
})

describe('sighting', () => {
  const SIGHTING = `query ($id: ID!) { sighting(id: $id) { id city } }`

  it('returns the sighting with that id', async () => {
    fakeDatabase([sightingRow(42)])
    const { sighting } = await run(SIGHTING, { id: '42' })

    assert.deepEqual(sighting, { id: '42', city: 'Trondheim' })
  })

  it('returns null for an id that does not exist', async () => {
    fakeDatabase([])
    const { sighting } = await run(SIGHTING, { id: '999999' })

    assert.equal(sighting, null)
  })

  it('returns null without asking the database for a non-numeric id', async () => {
    fakeDatabase([sightingRow(1)])
    const { sighting } = await run(SIGHTING, { id: '1abc' })

    assert.equal(sighting, null)
    assert.equal(calls.length, 0)
  })
})

describe('sightingClusters', () => {
  const CLUSTERS = `
    query ($search: String, $filter: SightingFilter, $zoom: Int!, $bounds: MapBounds) {
      sightingClusters(search: $search, filter: $filter, zoom: $zoom, bounds: $bounds) {
        latitude longitude count sightingId city state country exact
      }
    }`

  // Always answers with the rows, also though the SQL has COUNT(*) in it,
  // which fakeDatabase takes for the list's count query.
  function fakeClusters(rows: unknown[]) {
    mock.method(pool, 'query', (sql: string, params: unknown[] = []) => {
      const places = fakePlaces(sql)
      if (places) return places
      calls.push({ sql, params })
      return Promise.resolve([rows])
    })
  }

  it('returns cluster counts, positions and pin-place fields', async () => {
    // MySQL gives COUNT and AVG as strings or BigInts, and ids as numbers.
    fakeClusters([
      {
        count: '3',
        latitude: '63.4',
        longitude: '10.4',
        sightingId: 7,
        city: 'Trondheim',
        state: null,
        country: 'no',
        exact: 1,
      },
    ])
    const { sightingClusters } = await run(CLUSTERS, { zoom: 4 })

    assert.deepEqual(sightingClusters, [
      {
        latitude: 63.4,
        longitude: 10.4,
        count: 3,
        sightingId: '7',
        city: 'Trondheim',
        state: null,
        country: 'no',
        exact: true,
      },
    ])
  })

  it('returns the location of the sighting nearest the group pin', async () => {
    fakeClusters([
      {
        count: 398,
        latitude: '41.88',
        longitude: '-87.63',
        sightingId: 7,
        city: 'Chicago',
        state: 'il',
        country: 'us',
        exact: 0,
      },
    ])
    const { sightingClusters } = await run(CLUSTERS, { zoom: 4 })
    assert.deepEqual(sightingClusters[0], {
      latitude: 41.88,
      longitude: -87.63,
      count: 398,
      sightingId: '7',
      city: 'Chicago',
      state: 'il',
      country: 'us',
      exact: false,
    })
    assert.match(calls[0].sql, /ROW_NUMBER\(\) OVER/)
    assert.match(calls[0].sql, /ORDER BY POW\(m\.latitude - c\.latitude, 2\)/)
    assert.match(calls[0].sql, /COS\(RADIANS\(c\.latitude\)\)/)
    assert.match(calls[0].sql, /p\.pinRank = 1/)
  })

  it('groups in cells that are 64 px wide at the zoom level', async () => {
    fakeClusters([])
    await run(CLUSTERS, { zoom: 2 })
    await run(CLUSTERS, { zoom: 3 })

    // 360 degrees are 256 * 2^zoom px wide, so a cell is 360 / 2^(zoom + 2).
    assert.deepEqual(calls[0].params, [22.5, 22.5, 1000])
    assert.deepEqual(calls[1].params, [11.25, 11.25, 1000])
  })

  it('only counts sightings with a position, inside the bounds', async () => {
    fakeClusters([])
    const bounds = { south: 50, west: 0, north: 70, east: 20 }
    await run(CLUSTERS, { zoom: 5, bounds })

    const { sql, params } = calls[0]
    assert.match(sql, /s\.LATITUDE IS NOT NULL/)
    assert.match(sql, /s\.LATITUDE BETWEEN \? AND \?/)
    const [south, north, west, east] = params.slice(2, 6) as number[]
    // Widened to whole cells, so they hold the area that was asked for.
    assert.ok(south <= 50 && north >= 70 && west <= 0 && east >= 20)
    assert.ok(north - south < 50 + 2 * 2.8125 && east - west < 20 + 2 * 2.8125)
  })

  it('widens the bounds to whole cells, so a zoomed-in view still holds its sightings', async () => {
    fakeClusters([])
    // Seattle, a view about 100 m wide at the deepest zoom, as the map asks
    // for it. Rounded to whole hundredths of a degree it would hold nothing.
    const [lat, lon] = [47.606389, -122.330833]
    const bounds = {
      south: 47.6063,
      west: -122.3309,
      north: 47.6065,
      east: -122.3307,
    }
    await run(CLUSTERS, { zoom: 18, bounds })

    const [south, north, west, east] = calls[0].params.slice(2, 6) as number[]
    assert.ok(south <= lat && lat <= north, 'latitude is inside')
    assert.ok(west <= lon && lon <= east, 'longitude is inside')
    // On the grid of cells, so a cell is never cut in two.
    const cell = 360 / 2 ** 20
    for (const edge of [south, north, west, east]) {
      assert.equal(edge / cell, Math.round(edge / cell))
    }
  })

  it('applies the same search and filters as the list', async () => {
    fakeClusters([])
    await run(CLUSTERS, {
      search: 'oslo',
      filter: { shape: 'light', country: 'no' },
      zoom: 5,
    })

    const { sql, params } = calls[0]
    assert.match(
      sql,
      /JOIN \(.*\) matches ON matches\.id = s\.UFO_SIGHTING_ID/s,
    )
    assert.match(sql, /sh\.NAME IN \(\?\)/)
    assert.match(sql, /l\.COUNTRY IN \(\?\)/)
    assert.ok(params.includes('light') && params.includes('no'))
    assert.ok(params.includes(1))
  })

  it('rejects a negative zoom', async () => {
    fakeClusters([])
    const response = await server.executeOperation({
      query: CLUSTERS,
      variables: { zoom: -1 },
    })
    assert.equal(response.body.kind, 'single')
    const { errors } = response.body.singleResult
    assert.equal(errors?.[0].extensions?.code, 'BAD_USER_INPUT')
    assert.equal(calls.length, 0)
  })

  it('answers the same request from memory, until a different one is made', async () => {
    fakeClusters([{ count: 1, latitude: 1, longitude: 2, sightingId: 3 }])
    await run(CLUSTERS, { zoom: 3 })
    await run(CLUSTERS, { zoom: 3 })
    assert.equal(calls.length, 1)

    await run(CLUSTERS, { zoom: 4 })
    assert.equal(calls.length, 2)
  })
})

describe('map groups after saving a sighting', () => {
  const owner: User = { id: 41, createdAt: '2026-01-01T00:00:00.000Z' }
  const input = {
    datetime: '2024-03-10T21:15',
    city: 'Oslo',
    state: null,
    country: 'no',
    shape: 'light',
    durationSeconds: 90,
    comments: 'Seen over the fjord.',
    latitude: 59.9,
    longitude: 10.7,
  }
  const CLUSTERS = `{
    sightingClusters(zoom: 4, bounds: { south: 50, west: 0, north: 70, east: 20 }) { count }
  }`
  const saved = { ...sightingRow(1), createdByUserId: owner.id }

  // Counts the map's trips to the database, and answers the edit's
  // ownership check and the save's transaction like MySQL would.
  function fakeMapAndSave() {
    let mapQueries = 0
    mock.method(pool, 'query', (sql: string) => {
      if (!sql.includes('pinRank')) return Promise.resolve([[saved]])
      mapQueries += 1
      return Promise.resolve([
        [{ count: mapQueries, latitude: 60, longitude: 10 }],
      ])
    })
    mock.method(pool, 'getConnection', async () => ({
      beginTransaction: async () => {},
      query: async (sql: string) => {
        if (sql.includes('FOR UPDATE')) return [[{ UFO_SIGHTING_ID: 1 }]]
        if (sql.startsWith('SELECT LOCATION_ID')) return [[{ LOCATION_ID: 7 }]]
        if (sql.startsWith('INSERT INTO SHAPES')) return [{ insertId: 3 }]
        if (sql.startsWith('INSERT INTO UFO_SIGHTINGS'))
          return [{ insertId: 1 }]
        if (sql.startsWith('UPDATE UFO_SIGHTINGS')) return [{ affectedRows: 1 }]
        return [[saved]]
      },
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
    }))
    return () => mapQueries
  }

  for (const { name, mutation, variables } of [
    {
      name: 'creating',
      mutation: `mutation ($input: CreateSightingInput!) {
        createSighting(input: $input) { id }
      }`,
      variables: { input },
    },
    {
      name: 'editing',
      mutation: `mutation ($id: ID!, $input: CreateSightingInput!) {
        updateSighting(id: $id, input: $input) { id }
      }`,
      variables: { id: '1', input },
    },
  ]) {
    it(`groups the same map area again after ${name} a sighting`, async () => {
      const mapQueries = fakeMapAndSave()
      await run(CLUSTERS)
      // The same area again comes from the cache.
      await run(CLUSTERS)
      assert.equal(mapQueries(), 1)

      await run(mutation, variables, owner)
      const { sightingClusters } = await run(CLUSTERS)

      assert.equal(mapQueries(), 2)
      assert.deepEqual(sightingClusters, [{ count: 2 }])
    })
  }
})

describe('sightings area filter', () => {
  const BOUNDS = { south: 1, west: 2, north: 3, east: 4 }

  it('limits both the page and the count to the area', async () => {
    fakeDatabase([sightingRow(1)])
    await run(
      `query ($filter: SightingFilter) { sightings(filter: $filter) { totalCount } }`,
      { filter: { bounds: BOUNDS } },
    )

    const pageAndTotal = calls.filter((call) => !call.sql.includes('GROUP BY'))
    const facets = calls.filter((call) => call.sql.includes('GROUP BY'))
    assert.equal(pageAndTotal.length, 2)
    assert.equal(facets.length, 2)
    for (const { sql, params } of [...pageAndTotal, ...facets]) {
      assert.match(
        sql,
        /s\.LATITUDE BETWEEN \? AND \? AND s\.LONGITUDE BETWEEN \? AND \?/,
      )
      // South and north, then west and east.
      assert.deepEqual(params.slice(0, 4), [1, 3, 2, 4])
    }
  })

  it('works together with the other filters', async () => {
    fakeDatabase([sightingRow(1)])
    await run(
      `query ($filter: SightingFilter) { sightings(filter: $filter) { totalCount } }`,
      { filter: { shape: 'light', bounds: BOUNDS } },
    )

    assert.deepEqual(calls[0].params.slice(0, 5), ['light', 1, 3, 2, 4])
  })

  it('tells whether a map group is all at one position', async () => {
    const response = { count: 2, latitude: 1, longitude: 2, sightingId: 3 }
    mock.method(pool, 'query', (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params })
      return Promise.resolve([[{ ...response, exact: 0 }]])
    })
    const { sightingClusters } = await run(
      `{ sightingClusters(zoom: 5) { exact } }`,
    )

    assert.deepEqual(sightingClusters, [{ exact: false }])
    assert.match(calls[0].sql, /MIN\(latitude\) = MAX\(latitude\)/)
    assert.match(calls[0].sql, /MIN\(longitude\) = MAX\(longitude\)/)
  })
})

describe('favorites', () => {
  const me: User = {
    id: 7,
    createdAt: '2025-01-01T00:00:00.000Z',
  }
  // Newest last, like rows added over time.
  let saved: { user: number; sighting: number }[]

  // A database that keeps what is saved, so the tests check what the API
  // does and not only which SQL it sends. Sightings 1 to 3 exist.
  function fakeFavorites(existing: { user: number; sighting: number }[] = []) {
    saved = [...existing]
    const exists = (id: unknown) => ['1', '2', '3'].includes(String(id))
    mock.method(pool, 'query', (sql: string, params: unknown[] = []) => {
      calls.push({ sql, params })
      if (sql.includes('INSERT INTO FAVORITES')) {
        const [user, sighting] = [params[0] as number, Number(params[1])]
        if (!saved.some((f) => f.user === user && f.sighting === sighting)) {
          saved.push({ user, sighting })
        }
        return Promise.resolve([{}])
      }
      if (sql.includes('DELETE FROM FAVORITES')) {
        const [user, sighting] = [params[0] as number, Number(params[1])]
        saved = saved.filter((f) => f.user !== user || f.sighting !== sighting)
        return Promise.resolve([{}])
      }
      if (sql.includes('COUNT(*)')) {
        const mine = saved.filter((f) => f.user === params[0])
        return Promise.resolve([
          [{ total: sql.includes('FROM FAVORITES') ? mine.length : 3 }],
        ])
      }
      if (sql.includes('FROM FAVORITES f')) {
        // Saved one second after the one before it.
        const rows = saved
          .map((f, index) => ({ f, index }))
          .filter(({ f }) => f.user === params[0])
          .reverse()
          .map(({ f, index }) => ({
            ...sightingRow(f.sighting),
            savedAt: `2025-01-01 00:00:${String(index).padStart(2, '0')}`,
          }))
        return Promise.resolve([rows])
      }
      if (sql.includes('UFO_SIGHTING_ID IN (?)')) {
        const ids = (params[1] as string[]).map(String)
        const rows = saved
          .filter(
            (f) => f.user === params[0] && ids.includes(String(f.sighting)),
          )
          .map((f) => ({ id: f.sighting }))
        return Promise.resolve([rows])
      }
      if (sql.includes('CREATED_BY_USER_ID = ?')) {
        return Promise.resolve([[1, 2, 3].map(sightingRow)])
      }
      if (sql.includes('s.UFO_SIGHTING_ID = ?')) {
        return Promise.resolve([
          exists(params[0]) ? [sightingRow(Number(params[0]))] : [],
        ])
      }
      throw new Error(`Unexpected query: ${sql}`)
    })
  }

  const lookups = () => calls.filter((c) => c.sql.includes('IN (?)'))
  const favoritesCall = () =>
    calls.find(
      (c) => c.sql.includes('FROM FAVORITES f') && !c.sql.includes('COUNT(*)'),
    )!
  const FAVORITES_PAGE = `query ($first: Int, $after: String) {
    me {
      favorites(first: $first, after: $after) {
        totalCount
        pageInfo { hasNextPage endCursor }
        edges { node { id } }
      }
    }
  }`

  async function errorCode(query: string, user: User | null) {
    const response = await server.executeOperation(
      { query },
      { contextValue: { user } },
    )
    assert.equal(response.body.kind, 'single')
    return response.body.singleResult.errors?.[0]?.extensions?.code
  }

  const FAVORITE = (id: string) =>
    `mutation { favoriteSighting(id: "${id}") { id favoritedByMe } }`
  const UNFAVORITE = (id: string) =>
    `mutation { unfavoriteSighting(id: "${id}") { id favoritedByMe } }`

  it('saves a favorite for the user from the context, and says so', async () => {
    fakeFavorites()
    const data = await run(FAVORITE('2'), undefined, me)

    assert.deepEqual(data.favoriteSighting, { id: '2', favoritedByMe: true })
    assert.deepEqual(saved, [{ user: 7, sighting: 2 }])
    const insert = calls.find((c) => c.sql.includes('INSERT INTO FAVORITES'))!
    assert.deepEqual(insert.params, [7, '2'])
    assert.match(insert.sql, /ON DUPLICATE KEY UPDATE/)
  })

  it('does not fail, or save twice, when it is saved again', async () => {
    fakeFavorites()
    await run(FAVORITE('2'), undefined, me)
    const again = await run(FAVORITE('2'), undefined, me)

    assert.equal(again.favoriteSighting.favoritedByMe, true)
    assert.equal(saved.length, 1)
  })

  it('removes a favorite, and does not fail when it is removed again', async () => {
    fakeFavorites([{ user: 7, sighting: 2 }])
    const first = await run(UNFAVORITE('2'), undefined, me)
    const second = await run(UNFAVORITE('2'), undefined, me)

    assert.equal(first.unfavoriteSighting.favoritedByMe, false)
    assert.equal(second.unfavoriteSighting.favoritedByMe, false)
    assert.deepEqual(saved, [])
  })

  it('leaves the favorites of other users alone', async () => {
    fakeFavorites([{ user: 8, sighting: 2 }])
    await run(UNFAVORITE('2'), undefined, me)

    assert.deepEqual(saved, [{ user: 8, sighting: 2 }])
    const data = await run(
      `{ sighting(id: "2") { favoritedByMe } }`,
      undefined,
      me,
    )
    assert.equal(data.sighting.favoritedByMe, false)
  })

  for (const [name, query] of [
    ['saving', FAVORITE('1')],
    ['removing', UNFAVORITE('1')],
  ] as const) {
    it(`requires a user key for ${name}, before touching the database`, async () => {
      fakeFavorites()

      assert.equal(await errorCode(query, null), 'UNAUTHENTICATED')
      assert.equal(calls.length, 0)
    })
  }

  it('reports a sighting that does not exist, and saves nothing', async () => {
    fakeFavorites()

    assert.equal(await errorCode(FAVORITE('99'), me), 'NOT_FOUND')
    assert.equal(await errorCode(UNFAVORITE('99'), me), 'NOT_FOUND')
    assert.deepEqual(saved, [])
    assert.ok(calls.every((c) => !c.sql.includes('INSERT')))
  })

  it('lists the favorites of me, the most recently saved first', async () => {
    fakeFavorites([
      { user: 7, sighting: 1 },
      { user: 8, sighting: 2 },
      { user: 7, sighting: 3 },
      { user: 7, sighting: 2 },
    ])
    const data = await run(FAVORITES_PAGE, undefined, me)

    assert.deepEqual(
      data.me.favorites.edges.map(
        (edge: { node: { id: string } }) => edge.node.id,
      ),
      ['2', '3', '1'],
    )
    assert.equal(data.me.favorites.totalCount, 3)
    assert.equal(data.me.favorites.pageInfo.hasNextPage, false)
    assert.match(favoritesCall().sql, /ORDER BY f\.CREATED_AT DESC/)
    // One extra row tells whether there is a next page.
    assert.deepEqual(favoritesCall().params, [7, 21])
  })

  it('pages the favorites after the time and id of the last one', async () => {
    fakeFavorites([
      { user: 7, sighting: 1 },
      { user: 7, sighting: 3 },
      { user: 7, sighting: 2 },
    ])
    const page = await run(FAVORITES_PAGE, { first: 2 }, me)
    assert.equal(page.me.favorites.edges.length, 2)
    assert.equal(page.me.favorites.pageInfo.hasNextPage, true)

    calls = []
    await run(
      FAVORITES_PAGE,
      { first: 2, after: page.me.favorites.pageInfo.endCursor },
      me,
    )
    // The id tells favorites saved in the same second apart.
    assert.ok(
      favoritesCall().sql.includes(
        '(f.CREATED_AT < ? OR (f.CREATED_AT = ? AND f.UFO_SIGHTING_ID < ?))',
      ),
    )
    assert.deepEqual(favoritesCall().params, [
      7,
      '2025-01-01 00:00:01',
      '2025-01-01 00:00:01',
      3,
      3,
    ])
  })

  it('pages the favorites 20 by default and at most 100', async () => {
    fakeFavorites()
    await run(FAVORITES_PAGE, undefined, me)
    await run(FAVORITES_PAGE, { first: 500 }, me)
    assert.deepEqual(
      calls
        .filter((c) => c.sql.includes('FROM FAVORITES f'))
        .map((c) => c.params.at(-1)),
      [21, 101],
    )
  })

  it('rejects an invalid favorites cursor without querying the database', async () => {
    fakeFavorites([{ user: 7, sighting: 1 }])
    for (const after of [
      'not a cursor',
      Buffer.from(JSON.stringify({ savedAt: "x' OR 1=1", id: 1 })).toString(
        'base64',
      ),
    ]) {
      const response = await server.executeOperation(
        { query: FAVORITES_PAGE, variables: { after } },
        { contextValue: { user: me } },
      )
      assert.equal(response.body.kind, 'single')
      if (response.body.kind !== 'single') return
      assert.equal(
        response.body.singleResult.errors?.[0].extensions?.code,
        'BAD_USER_INPUT',
      )
    }
    assert.deepEqual(calls, [])
  })

  it('finds out which of a page of sightings are saved with one query', async () => {
    fakeFavorites([
      { user: 7, sighting: 1 },
      { user: 7, sighting: 3 },
    ])
    const data = await run(
      `{ me { sightings { edges { node { id favoritedByMe } } } } }`,
      undefined,
      me,
    )

    assert.deepEqual(
      data.me.sightings.edges.map(
        (edge: { node: { favoritedByMe: boolean } }) => edge.node.favoritedByMe,
      ),
      [true, false, true],
    )
    assert.equal(lookups().length, 1)
    assert.deepEqual(lookups()[0].params, [7, ['1', '2', '3']])
  })

  it('says false without asking the database when there is no user', async () => {
    fakeFavorites([{ user: 7, sighting: 1 }])
    const data = await run(`{ sighting(id: "1") { favoritedByMe } }`)

    assert.equal(data.sighting.favoritedByMe, false)
    assert.equal(lookups().length, 0)
  })
})
