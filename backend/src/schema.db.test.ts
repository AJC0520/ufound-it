import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'
import { ApolloServer } from '@apollo/server'
import type { RowDataPacket } from 'mysql2/promise'
import { pool } from './db/pool.ts'
import { resolvers, typeDefs } from './schema.ts'

// These tests run the real queries against a real database, to check
// what the tests in schema-tests/ cannot: case-insensitive search and
// sorting and paging across the whole result set. They skip themselves when no database is configured, which
// keeps `npm run test` working without MySQL (and in CI). To run them:
//  npx tsx --env-file=.env --test src/schema.db.test.ts
const hasDatabase = Boolean(process.env.DB_NAME)

type Node = {
  id: string
  datetime: string | null
  datePosted: string | null
  city: string | null
  shape: string | null
  comments: string | null
}
type Page = {
  totalCount: number
  totalCountCapped: boolean
  suggestion: string | null
  pageInfo: { hasNextPage: boolean; endCursor: string | null }
  edges: { node: Node }[]
}

const server = new ApolloServer({ typeDefs, resolvers })

async function sightings(variables: Record<string, unknown>): Promise<Page> {
  const response = await server.executeOperation({
    query: `
      query ($search: String, $filter: SightingFilter, $sort: SightingSort,
             $first: Int, $after: String) {
        sightings(search: $search, filter: $filter, sort: $sort,
                  first: $first, after: $after) {
          totalCount
          totalCountCapped
          suggestion
          pageInfo { hasNextPage endCursor }
          edges { node { id datetime datePosted city shape comments } }
        }
      }`,
    variables,
  })
  assert.equal(response.body.kind, 'single')
  const { data, errors } = response.body.singleResult
  assert.equal(errors, undefined)
  return (data as { sightings: Page }).sightings
}

const ids = (page: Page) => page.edges.map((edge) => edge.node.id)

// Follows the cursors for a few pages, like the client's "load more".
async function loadPages(variables: Record<string, unknown>, pages: number) {
  const loaded: string[] = []
  let after: string | null = null
  let count: Pick<Page, 'totalCount' | 'totalCountCapped'> | undefined
  for (let i = 0; i < pages; i++) {
    const page: Page = await sightings({ ...variables, after })
    const pageCount = {
      totalCount: page.totalCount,
      totalCountCapped: page.totalCountCapped,
    }
    if (count) assert.deepEqual(pageCount, count)
    else count = pageCount
    loaded.push(...ids(page))
    after = page.pageInfo.endCursor
  }
  return loaded
}

describe('sightings against the real database', { skip: !hasDatabase }, () => {
  after(() => pool.end())

  for (const variables of [{}, { search: 'hovering' }]) {
    it(`preserves ${variables.search ? 'exact' : 'capped'} counts through cursor pagination`, async () => {
      const first = await sightings({ ...variables, first: 1 })
      assert.equal(first.totalCountCapped, !variables.search)
      assert.ok(first.pageInfo.hasNextPage)
      const next = await sightings({
        ...variables,
        first: 1,
        after: first.pageInfo.endCursor,
      })
      assert.equal(next.totalCount, first.totalCount)
      assert.equal(next.totalCountCapped, first.totalCountCapped)
      assert.notEqual(next.edges[0].node.id, first.edges[0].node.id)
    })
  }

  it('finds the same sightings whatever the case of the search', async () => {
    const lower = await sightings({ search: 'light', first: 50 })
    const upper = await sightings({ search: 'LIGHT', first: 50 })
    const mixed = await sightings({ search: 'LiGhT', first: 50 })

    assert.ok(lower.totalCount > 0, 'the dataset should contain "light"')
    assert.equal(upper.totalCount, lower.totalCount)
    assert.equal(mixed.totalCount, lower.totalCount)
    assert.deepEqual(ids(upper), ids(lower))
    assert.deepEqual(ids(mixed), ids(lower))
  })

  it('matches whole words in the comments, not parts of words', async () => {
    const page = await sightings({ search: 'ball', first: 100 })

    assert.ok(page.totalCount > 0, 'the dataset should contain "ball"')
    for (const { node } of page.edges) {
      assert.ok(
        /(^|[^\p{L}\p{N}])ball/iu.test(node.city ?? '') ||
          /^ball/i.test(node.shape ?? '') ||
          /\bball\b/i.test(node.comments ?? ''),
        `sighting ${node.id} matched without the word "ball"`,
      )
    }
  })

  it('finds a city and a country named in the same search', async () => {
    const page = await sightings({ search: 'oslo norway', first: 50 })

    assert.ok(page.totalCount > 0, 'the dataset should contain Oslo')
    for (const { node } of page.edges) {
      assert.ok(
        node.city === 'oslo' || /oslo/i.test(node.comments ?? ''),
        `sighting ${node.id} matched without "oslo"`,
      )
    }
  })

  it('suggests the right spelling of a place when nothing matches', async () => {
    const page = await sightings({ search: 'Tronheim', first: 1 })
    assert.equal(page.totalCount, 0)
    assert.equal(page.suggestion, 'trondheim')
  })

  it('returns fewer results when the search is narrower', async () => {
    const all = await sightings({ first: 1 })
    // Fewer matches than the 10000 the count stops at, so the count is exact.
    const some = await sightings({ search: 'hovering', first: 1 })
    const none = await sightings({ search: 'zzzzqqqq-no-such-word', first: 1 })

    assert.ok(some.totalCount < all.totalCount)
    assert.equal(none.totalCount, 0)
    assert.deepEqual(none.edges, [])
  })

  it('only returns sightings that match the filter', async () => {
    const page = await sightings({ filter: { shape: 'light' }, first: 50 })

    assert.ok(page.edges.length > 0)
    for (const { node } of page.edges) {
      assert.equal(node.shape?.toLowerCase(), 'light')
    }
  })

  for (const sort of [
    'DATE_DESC',
    'DATE_ASC',
    'POSTED_DESC',
    'CITY_ASC',
    'SHAPE_ASC',
  ]) {
    it(`gives the same order paging as in one big page (${sort})`, async () => {
      const onePage = await sightings({ sort, first: 60 })
      const paged = await loadPages({ sort, first: 20 }, 3)

      assert.deepEqual(paged, ids(onePage))
      assert.equal(new Set(paged).size, paged.length, 'no duplicates')
    })
  }

  for (const [sort, field] of [
    ['CITY_ASC', 'city'],
    ['SHAPE_ASC', 'shape'],
  ] as const) {
    it(`hydrates joined-sort pages without changing filtered order or fields (${sort})`, async () => {
      const column = sort === 'CITY_ASC' ? 'l.CITY' : 'sh.NAME'
      const [expected] = await pool.query<RowDataPacket[]>(
        `SELECT s.UFO_SIGHTING_ID AS id, NULLIF(l.CITY, '') AS city,
                sh.NAME AS shape, s.COMMENTS AS comments
         FROM UFO_SIGHTINGS s
         LEFT JOIN LOCATIONS l ON l.LOCATION_ID = s.LOCATION_ID
         LEFT JOIN SHAPES sh ON sh.SHAPE_ID = s.SHAPE_ID
         WHERE l.COUNTRY = ?
         ORDER BY NULLIF(${column}, '') IS NULL, ${column}, s.UFO_SIGHTING_ID`,
        ['no'],
      )
      assert.ok(expected.length > 7, 'the fixture should span several pages')
      const actual: Pick<Node, 'id' | 'city' | 'shape' | 'comments'>[] = []
      let after: string | null = null
      let page: Page
      do {
        page = await sightings({
          sort,
          filter: { country: ['no'] },
          first: 7,
          after,
        })
        actual.push(
          ...page.edges.map(({ node }) => ({
            id: node.id,
            city: node.city,
            shape: node.shape,
            comments: node.comments,
          })),
        )
        after = page.pageInfo.endCursor
      } while (page.pageInfo.hasNextPage)
      assert.deepEqual(
        actual,
        expected.map((row) => ({
          id: String(row.id),
          city: row.city,
          shape: row.shape,
          comments: row.comments,
        })),
      )
    })

    it(`puts missing values last and returns every sighting once (${sort})`, async () => {
      const seen = new Set<string>()
      let missingSeen = false
      let after: string | null = null
      let page: Page

      do {
        page = await sightings({ sort, first: 100, after })
        assert.ok(page.edges.length > 0, 'the dataset should contain sightings')
        if (after === null) {
          assert.ok(page.edges[0].node[field], 'real names should come first')
        }

        for (const { node } of page.edges) {
          assert.ok(!seen.has(node.id), `duplicate sighting ${node.id}`)
          seen.add(node.id)
          if (node[field] === null || node[field] === '') {
            missingSeen = true
          } else {
            assert.equal(
              missingSeen,
              false,
              'a real name followed a missing value',
            )
          }
        }

        after = page.pageInfo.endCursor
      } while (page.pageInfo.hasNextPage)

      // totalCount stops at 10000, so compare with the table itself.
      const [[{ total }]] = await pool.query<RowDataPacket[]>(
        'SELECT COUNT(*) AS total FROM UFO_SIGHTINGS',
      )
      assert.equal(seen.size, total, 'every sighting should be returned')
    })
  }

  it('sorts by date across page boundaries', async () => {
    const dates: string[] = []
    let after: string | null = null
    for (let i = 0; i < 3; i++) {
      const page: Page = await sightings({
        sort: 'DATE_ASC',
        first: 20,
        after,
      })
      dates.push(...page.edges.map((edge) => edge.node.datetime ?? ''))
      after = page.pageInfo.endCursor
    }

    // ISO 8601 strings sort the same as the dates they describe.
    assert.deepEqual(dates, [...dates].sort())
  })

  // NUFORC posted reports in batches, up to 1,510 on one day, so small
  // pages end in the middle of a run of equal submission dates.
  it('pages through sightings submitted on the same date in id order', async () => {
    const onePage = await sightings({ sort: 'POSTED_DESC', first: 100 })
    const paged = await loadPages({ sort: 'POSTED_DESC', first: 7 }, 15)

    assert.deepEqual(paged.slice(0, 100), ids(onePage))
    assert.equal(new Set(paged).size, paged.length, 'no duplicates')

    const nodes = onePage.edges.map((edge) => edge.node)
    let ties = 0
    for (const [index, node] of nodes.slice(1).entries()) {
      const previous = nodes[index]
      const posted = node.datePosted ?? ''
      const previousPosted = previous.datePosted ?? ''
      assert.ok(posted <= previousPosted, `sighting ${node.id} is out of order`)
      if (posted === previousPosted) {
        ties++
        assert.ok(
          Number(node.id) < Number(previous.id),
          `sighting ${node.id} should come before ${previous.id}`,
        )
      }
    }
    assert.ok(ties > 0, 'the newest sightings should share submission dates')
  })

  it('reports the end of the results', async () => {
    // A filter keeps the number of pages small.
    const filter = { shape: 'cigar' }
    let page = await sightings({ filter, first: 100 })
    const totalCount = page.totalCount
    assert.equal(page.totalCountCapped, false)
    let loaded = page.edges.length
    while (page.pageInfo.hasNextPage) {
      page = await sightings({
        filter,
        first: 100,
        after: page.pageInfo.endCursor,
      })
      assert.equal(page.totalCount, totalCount)
      assert.equal(page.totalCountCapped, false)
      loaded += page.edges.length
    }

    assert.ok(page.edges.length > 0, 'the last page should not be empty')
    assert.equal(loaded, page.totalCount)
  })
})
