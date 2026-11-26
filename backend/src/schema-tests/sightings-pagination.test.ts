import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { describe, it, mock } from 'node:test'
import {
  SIGHTINGS,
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

    resetCalls()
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
    resetCalls()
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
      assert.deepEqual(count.params, ['light%', 'light%', '+light', 10001])

      for (const rows of [[sightingRow(2), sightingRow(3)], []]) {
        const after = sightings.edges[0].cursor
        resetCalls()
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

    resetCalls()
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
    resetCalls()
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
    resetCalls()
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

    resetCalls()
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
    resetCalls()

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
