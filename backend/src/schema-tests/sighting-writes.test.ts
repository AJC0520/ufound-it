import assert from 'node:assert/strict'
import { describe, it, mock } from 'node:test'
import { pool } from '../db/pool.ts'
import type { User } from '../db/users.ts'
import {
  calls,
  fakeDatabase,
  fakeWriteDatabase,
  listCall,
  resetBetweenTests,
  run,
  server,
  sightingRow,
} from './helpers.ts'

resetBetweenTests()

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
        if (sql.startsWith('SELECT SHAPE_ID')) return [[{ SHAPE_ID: 9 }]]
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
    fakeWriteDatabase([original])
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
      fakeWriteDatabase(scenario.rows)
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
    fakeWriteDatabase([original])
    const error = await failure(owner, { ...input, comments: '' })
    assert.equal(error?.extensions.code, 'BAD_USER_INPUT')
    assert.deepEqual(error?.extensions.fieldErrors, [
      { field: 'comments', message: 'comments is required.' },
    ])
  })

  it('rechecks ownership under a lock before writing any location or shape', async () => {
    fakeWriteDatabase([original])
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
    fakeWriteDatabase([original])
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
    fakeWriteDatabase()
    let committed = false
    let released = false
    mock.method(pool, 'getConnection', async () => ({
      beginTransaction: async () => {},
      query: async (sql: string, params: unknown[]) => {
        calls.push({ sql, params })
        if (sql.startsWith('SELECT LOCATION_ID')) return [[{ LOCATION_ID: 7 }]]
        if (sql.startsWith('SELECT SHAPE_ID')) return [[{ SHAPE_ID: 3 }]]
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
    fakeWriteDatabase()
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
    // Only the shapes lookup, nothing is written.
    assert.equal(
      calls.every((call) => call.sql.includes('FROM SHAPES')),
      true,
    )
  })
})
