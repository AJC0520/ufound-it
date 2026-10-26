import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it, mock } from 'node:test'
import { ApolloServer } from '@apollo/server'
import { pool } from './db/pool.ts'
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
  }
}

function fakeDatabase(rows: unknown[], total = rows.length) {
  mock.method(pool, 'query', (sql: string, params: unknown[] = []) => {
    calls.push({ sql, params })
    return Promise.resolve(sql.includes('COUNT(*)') ? [[{ total }]] : [rows])
  })
}

const server = new ApolloServer({ typeDefs, resolvers })

async function run(query: string, variables?: Record<string, unknown>) {
  const response = await server.executeOperation({ query, variables })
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
      pageInfo { hasNextPage endCursor }
      edges { cursor node { id } }
    }
  }`

const listCall = () => calls.find((call) => !call.sql.includes('COUNT(*)'))!

beforeEach(() => {
  calls = []
})
afterEach(() => {
  mock.restoreAll()
})

describe('filter options', () => {
  for (const [field, table, column, values] of [
    ['shapes', 'SHAPES', 'NAME', ['disk', 'light']],
    ['countries', 'LOCATIONS', 'COUNTRY', ['no', 'us']],
  ] as const) {
    it(`returns distinct, non-null, sorted ${field} from the database`, async () => {
      fakeDatabase(values.map((value) => ({ value })))
      const data = await run(`{ ${field} }`)
      assert.deepEqual(data[field], values)
      assert.equal(
        calls[0].sql,
        `SELECT DISTINCT ${column} AS value FROM ${table} WHERE ${column} IS NOT NULL ORDER BY ${column}`,
      )
    })

    it(`returns an empty ${field} list when no values exist`, async () => {
      fakeDatabase([])
      assert.deepEqual((await run(`{ ${field} }`))[field], [])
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
      values: ['ca', 'no', 'us'],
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
  it('matches city, shape and comments with a trimmed pattern', async () => {
    fakeDatabase([])
    await run(SIGHTINGS, { search: '  Light ' })

    const { sql, params } = listCall()
    assert.match(
      sql,
      /WHERE \(l\.CITY LIKE \? OR sh\.NAME LIKE \? OR s\.COMMENTS LIKE \?\)/,
    )
    assert.deepEqual(params.slice(0, 3), ['%Light%', '%Light%', '%Light%'])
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
    CITY_ASC: "NULLIF(l.CITY, '') IS NULL, l.CITY ASC, s.UFO_SIGHTING_ID ASC",
    SHAPE_ASC:
      "NULLIF(sh.NAME, '') IS NULL, sh.NAME ASC, s.UFO_SIGHTING_ID ASC",
  }

  for (const [sort, clause] of Object.entries(orders)) {
    it(`orders by ${sort} in the database`, async () => {
      fakeDatabase([])
      await run(SIGHTINGS, { sort })

      assert.ok(listCall().sql.includes(`ORDER BY ${clause} LIMIT ? OFFSET ?`))
    })
  }

  it('sorts newest first by default', async () => {
    fakeDatabase([])
    await run(SIGHTINGS)

    assert.ok(listCall().sql.includes('ORDER BY s.SIGHTING_DATETIME DESC'))
  })
})

describe('sightings pagination', () => {
  it('returns a page with the total across all pages', async () => {
    fakeDatabase([sightingRow(1), sightingRow(2)], 5)
    const { sightings } = await run(SIGHTINGS, { first: 2 })

    assert.equal(sightings.totalCount, 5)
    assert.deepEqual(
      sightings.edges.map((edge: { node: { id: string } }) => edge.node.id),
      ['1', '2'],
    )
    assert.equal(sightings.pageInfo.hasNextPage, true)
    assert.equal(sightings.pageInfo.endCursor, sightings.edges[1].cursor)
  })

  it('continues from the cursor and ends on the last page', async () => {
    fakeDatabase([sightingRow(1), sightingRow(2)], 3)
    const first = await run(SIGHTINGS, { first: 2 })

    calls = []
    mock.restoreAll()
    fakeDatabase([sightingRow(3)], 3)
    const { sightings } = await run(SIGHTINGS, {
      first: 2,
      after: first.sightings.pageInfo.endCursor,
    })

    assert.deepEqual(listCall().params.slice(-2), [2, 2]) // LIMIT 2 OFFSET 2
    assert.equal(sightings.pageInfo.hasNextPage, false)
  })

  it('keeps the page size between 1 and 100', async () => {
    fakeDatabase([])
    await run(SIGHTINGS, { first: 500 })
    await run(SIGHTINGS, { first: 0 })

    const limits = calls
      .filter((call) => !call.sql.includes('COUNT(*)'))
      .map((call) => call.params.at(-2))
    assert.deepEqual(limits, [100, 1])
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
