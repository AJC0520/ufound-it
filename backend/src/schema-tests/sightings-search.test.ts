import assert from 'node:assert/strict'
import { describe, it, mock } from 'node:test'
import { pool } from '../db/pool.ts'
import { COUNTRIES_SQL } from '../db/sighting-search.ts'
import {
  SIGHTINGS,
  calls,
  fakeDatabase,
  fakePlaces,
  listCall,
  placeLoads,
  resetBetweenTests,
  resetCalls,
  run,
  server,
  sightingRow,
} from './helpers.ts'

resetBetweenTests()

describe('filter options', () => {
  const options = [
    {
      field: 'shapes',
      sql: 'SELECT DISTINCT NAME AS value FROM SHAPES WHERE NAME IS NOT NULL ORDER BY NAME ASC',
      values: ['circle', 'light', 'triangle'],
    },
    {
      field: 'countries',
      sql: COUNTRIES_SQL,
      values: ['ca', 'fr', 'jp', 'no', 'nz', 'us'],
    },
  ]

  it('returns only countries that have a sighting', () => {
    assert.match(COUNTRIES_SQL, /EXISTS \(SELECT 1 FROM UFO_SIGHTINGS s/)
  })

  for (const { field, sql, values } of options) {
    it(`returns ${field} selected distinctly, without nulls and sorted by the database`, async () => {
      fakeDatabase(values.map((value) => ({ value })))
      const data = await run(`{ ${field} }`)

      assert.deepEqual(data[field], values)
      assert.equal(calls.length, 1)
      assert.equal(calls[0].sql, sql)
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
  // Only run when the query asks for them.
  it('does not count the filter options when the query does not ask for them', async () => {
    fakeDatabase([])
    await run(SIGHTINGS)

    assert.ok(calls.length > 0)
    assert.ok(calls.every((call) => !call.sql.includes('GROUP BY')))
  })

  it('does not join the other dimension for unfiltered facet counts', async () => {
    fakeDatabase([])
    await run(`{
      sightings {
        shapeCounts { value }
        countryCounts { value }
      }
    }`)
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
      sightings(filter: { state: "ca", shape: ["light"] }) {
        shapeCounts { value }
        countryCounts { value }
      }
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

  // The country names alone miss these: "usa" starts no word in "united
  // states", and "uk" starts "ukraine".
  for (const [search, place, notPlace] of [
    ['us', 2, 1],
    ['usa', 2, 1],
    ['america', 2, 1],
    ['gb', 5, 6],
    ['uk', 5, 6],
    ['england', 5, 6],
    ['britain', 5, 6],
  ] as const) {
    it(`matches "${search}" as a country name or code`, async () => {
      fakeDatabase([])
      await run(SIGHTINGS, { search })
      const { params } = listCall()
      assert.ok(params.includes(place))
      assert.ok(!params.includes(notPlace))
    })
  }

  it('still matches the start of a country name', async () => {
    fakeDatabase([])
    await run(SIGHTINGS, { search: 'ukr' })
    const { params } = listCall()
    assert.ok(params.includes(6))
    assert.ok(!params.includes(5))
  })

  it('loads the places once, not for every search', async () => {
    fakeDatabase([])
    placeLoads.count = 0
    await run(SIGHTINGS, { search: 'oslo' })
    await run(SIGHTINGS, { search: 'york' })
    assert.equal(placeLoads.count, 1)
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
        'WHERE ((s.SHAPE_ID IN (?)) OR (MATCH(s.COMMENTS) AGAINST (? IN BOOLEAN MODE)) + 0 > 0)',
      ),
    )
    assert.ok(!sql.includes('UNION'))
    assert.deepEqual(params, [1, '+light', 21])
  })

  // A bare MATCH would make MySQL read every match through the FULLTEXT
  // index and sort them all, instead of reading in date order (#291).
  it('reads in date order when many match a word that is only in comments', async () => {
    fakeDatabase([], 20000)
    await run(SIGHTINGS, { search: 'hovering' })

    const { sql, params } = listCall()
    assert.ok(
      sql.includes(
        'WHERE ((MATCH(s.COMMENTS) AGAINST (? IN BOOLEAN MODE)) + 0 > 0)',
      ),
    )
    assert.ok(!sql.includes('UNION'))
    assert.deepEqual(params, ['+hovering', 21])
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

  it('keeps only letters and digits, so operators are text', async () => {
    fakeDatabase([])
    await run(SIGHTINGS, { search: 'bright -light* "Tromsø" 100%_' })

    assert.equal(listCall().params[0], '+bright +light +tromsø +100')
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

describe('sightings area filter', () => {
  const BOUNDS = { south: 1, west: 2, north: 3, east: 4 }

  it('limits both the page and the count to the area', async () => {
    fakeDatabase([sightingRow(1)])
    await run(
      `query ($filter: SightingFilter) {
        sightings(filter: $filter) {
          totalCount
          shapeCounts { value }
          countryCounts { value }
        }
      }`,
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
    // Each place's lowest and highest position, compared across the group.
    assert.match(calls[0].sql, /MIN\(minLatitude\) = MAX\(maxLatitude\)/)
    assert.match(calls[0].sql, /MIN\(minLongitude\) = MAX\(maxLongitude\)/)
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

// A date that is not a real day used to reach MySQL and fail there as an
// internal error (#309).
describe('date filter', () => {
  const queries = {
    sightings: `query ($filter: SightingFilter) {
      sightings(filter: $filter) { totalCount }
    }`,
    sightingClusters: `query ($filter: SightingFilter) {
      sightingClusters(filter: $filter, zoom: 3) { count }
    }`,
  }

  for (const [name, query] of Object.entries(queries)) {
    for (const field of ['dateFrom', 'dateTo']) {
      for (const value of ['not-a-date', '2020-02-30', '2005-1-31', '']) {
        it(`${name} rejects ${field} ${JSON.stringify(value)} as the user's error`, async () => {
          fakeDatabase([])
          const response = await server.executeOperation({
            query,
            variables: { filter: { [field]: value } },
          })
          assert.equal(response.body.kind, 'single')
          const [error] = response.body.singleResult.errors ?? []
          assert.equal(error?.extensions?.code, 'BAD_USER_INPUT')
          assert.match(
            error.message,
            new RegExp(`^${field} must be a real date`),
          )
          assert.equal(calls.length, 0)
        })
      }
    }
  }

  it('accepts real dates, including a leap day', async () => {
    fakeDatabase([])
    await run(queries.sightings, {
      filter: { dateFrom: '2020-02-29', dateTo: '2020-12-31' },
    })

    const count = calls.find((call) => call.sql.includes('AS total'))!
    assert.ok(count.params.includes('2020-02-29'))
    assert.ok(count.params.includes('2020-12-31'))
  })
})
