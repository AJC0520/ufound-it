import assert from 'node:assert/strict'
import { describe, it, mock } from 'node:test'
import { pool } from '../db/pool.ts'
import type { User } from '../db/users.ts'
import {
  calls,
  fakeDatabase,
  listCall,
  resetBetweenTests,
  resetCalls,
  run,
  server,
  sightingRow,
} from './helpers.ts'

resetBetweenTests()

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
    resetCalls()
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
