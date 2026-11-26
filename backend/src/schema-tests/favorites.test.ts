import assert from 'node:assert/strict'
import { describe, it, mock } from 'node:test'
import { pool } from '../db/pool.ts'
import type { User } from '../db/users.ts'
import {
  calls,
  resetBetweenTests,
  resetCalls,
  run,
  server,
  sightingRow,
} from './helpers.ts'

resetBetweenTests()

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

    resetCalls()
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
