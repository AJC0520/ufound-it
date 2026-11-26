import assert from 'node:assert/strict'
import { describe, it, mock } from 'node:test'
import { pool } from '../db/pool.ts'
import {
  SIGHTINGS,
  calls,
  fakeDatabase,
  listCall,
  resetBetweenTests,
  resetCalls,
  run,
  sightingRow,
} from './helpers.ts'

resetBetweenTests()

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

    resetCalls()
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

    resetCalls()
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
    assert.deepEqual(shapeFacet.params, [
      'bright%',
      'bright%',
      '+bright',
      'no',
      'us',
      '2000-01-01',
    ])

    const countryFacet = calls.find((call) =>
      call.sql.includes('GROUP BY l.COUNTRY'),
    )!
    assert.doesNotMatch(countryFacet.sql, /l\.COUNTRY IN/)
    assert.match(countryFacet.sql, /sh\.NAME IN \(\?, \?\)/)
    assert.deepEqual(countryFacet.params, [
      'bright%',
      'bright%',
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

  it('matches the start of city and shape, and whole words in comments', async () => {
    fakeDatabase([])
    await run(SIGHTINGS, { search: '  Light ' })

    const { sql, params } = listCall()
    assert.match(sql, /WHERE l\.CITY LIKE \?/)
    assert.match(sql, /WHERE sh\.NAME LIKE \?/)
    assert.ok(sql.includes('MATCH(COMMENTS) AGAINST (? IN BOOLEAN MODE)'))
    assert.ok(sql.includes('matches ON matches.id = s.UFO_SIGHTING_ID'))
    assert.deepEqual(params.slice(0, 3), ['Light%', 'Light%', '+light'])
  })

  it('uses the same search in the count', async () => {
    fakeDatabase([])
    await run(SIGHTINGS, { search: 'light' })

    const count = calls.find((call) => call.sql.includes('COUNT(*)'))!
    assert.ok(count.sql.includes('MATCH(COMMENTS)'))
    // The last param is the count limit.
    assert.deepEqual(count.params, ['light%', 'light%', '+light', 10001])
  })

  it('finds a page by reading in date order when many sightings match', async () => {
    fakeDatabase([], 20000)
    await run(SIGHTINGS, { search: 'light' })

    const { sql, params } = listCall()
    assert.ok(
      sql.includes(
        'WHERE (l.CITY LIKE ? OR sh.NAME LIKE ? OR MATCH(s.COMMENTS) AGAINST (? IN BOOLEAN MODE))',
      ),
    )
    assert.ok(!sql.includes('UNION'))
    assert.deepEqual(params, ['light%', 'light%', '+light', 21])
  })

  it('uses the indexes when few match or the sort is not by date', async () => {
    fakeDatabase([], 500)
    await run(SIGHTINGS, { search: 'light' })
    assert.ok(listCall().sql.includes('UNION'))

    resetCalls()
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

  it('requires every word and drops boolean mode operators', async () => {
    fakeDatabase([])
    await run(SIGHTINGS, { search: 'bright -light* "Tromsø"' })

    assert.equal(listCall().params[2], '+bright +light +tromsø')
  })

  it('puts the search params before the cursor and the limit', async () => {
    fakeDatabase([sightingRow(1), sightingRow(2)])
    const first = await run(SIGHTINGS, { search: 'light', first: 1 })

    resetCalls()
    await run(SIGHTINGS, {
      search: 'light',
      first: 1,
      after: first.sightings.pageInfo.endCursor,
    })

    // The search join comes first in the SQL, then the cursor, then LIMIT.
    assert.deepEqual(listCall().params, [
      'light%',
      'light%',
      '+light',
      '2005-01-01 00:30:00',
      '2005-01-01 00:30:00',
      1,
      2,
    ])
  })

  it('leaves out words the index does not contain', async () => {
    fakeDatabase([])
    await run(SIGHTINGS, { search: 'the ufo in NY' })

    assert.equal(listCall().params[2], '+ufo')
  })

  it('treats % and _ in the search as text', async () => {
    fakeDatabase([])
    await run(SIGHTINGS, { search: '100%_' })

    assert.deepEqual(listCall().params.slice(0, 2), [
      '100\\%\\_%',
      '100\\%\\_%',
    ])
  })

  it('only matches city and shape when no word can be searched', async () => {
    fakeDatabase([])
    await run(SIGHTINGS, { search: 'NY' })

    const { sql, params } = listCall()
    assert.ok(sql.includes('WHERE l.CITY LIKE ?'))
    assert.ok(!sql.includes('MATCH'))
    assert.deepEqual(params, ['NY%', 'NY%', 21])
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
