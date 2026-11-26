import assert from 'node:assert/strict'
import { after, describe, it, mock } from 'node:test'
import { ApolloServer } from '@apollo/server'
import type { RowDataPacket } from 'mysql2/promise'
import { clearOnThisDayCache } from './db/on-this-day.ts'
import { pool } from './db/pool.ts'
import type { SightingsArgs } from './db/sighting-sql.ts'
import { resolvers, typeDefs } from './schema.ts'

// These tests run the real queries against a real database, to check what
// the tests in schema-tests/ cannot: case-insensitive search, sorting and
// paging across real data, and that the queries use the indexes they were
// written for. They only read, and they skip themselves when no database is
// configured, which keeps `npm run test` working without MySQL (and in CI).
// To run them:
//  npx tsx --env-file=.env --test src/schema.db.test.ts
const hasDatabase = Boolean(process.env.DB_NAME)

// Spain has 77 sightings, 5 of them without a shape: 16 pages of 5, few
// enough to compare exactly with SQL. The shapes are missing on rows 73-77,
// so a page ends on a missing shape (row 75) and the next page has to start
// after it, which is a separate case in the cursor (afterCursor).
const FIXTURE_COUNTRY = 'es'
const FIXTURE_PAGE_SIZE = 5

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
type Variables = SightingsArgs & { after?: string | null }

const server = new ApolloServer({ typeDefs, resolvers })

async function execute<T>(
  query: string,
  variables: Record<string, unknown>,
): Promise<T> {
  const response = await server.executeOperation({ query, variables })
  assert.equal(response.body.kind, 'single')
  const { data, errors } = response.body.singleResult
  assert.equal(errors, undefined)
  return data as T
}

async function sightings(variables: Variables): Promise<Page> {
  const data = await execute<{ sightings: Page }>(
    `query ($search: String, $filter: SightingFilter, $sort: SightingSort,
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
  )
  return data.sightings
}

const ids = (nodes: Node[]) => nodes.map((node) => node.id)
const nodes = (page: Page) => page.edges.map((edge) => edge.node)

// Follows the cursors like the client's "load more": a given number of pages,
// or to the end when none is given. Every page must report the same count,
// since the count belongs to the search, not to the page.
async function loadPages(variables: Variables, pages = Infinity) {
  const loaded: Page[] = []
  let after: string | null = null
  do {
    const page: Page = await sightings({ ...variables, after })
    if (loaded.length > 0) {
      assert.equal(page.totalCount, loaded[0].totalCount)
      assert.equal(page.totalCountCapped, loaded[0].totalCountCapped)
    }
    loaded.push(page)
    after = page.pageInfo.endCursor
  } while (loaded.length < pages && loaded.at(-1)?.pageInfo.hasNextPage)
  return loaded
}

const allNodes = (pages: Page[]) => pages.flatMap(nodes)

// Both suites share the pool, so it is closed once, after all of them.
after(() => pool.end())

describe('sightings against the real database', { skip: !hasDatabase }, () => {
  for (const variables of [{}, { search: 'hovering' }] as Variables[]) {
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
    assert.deepEqual(ids(nodes(upper)), ids(nodes(lower)))
    assert.deepEqual(ids(nodes(mixed)), ids(nodes(lower)))
  })

  it('matches whole words in the comments, not parts of words', async () => {
    const page = await sightings({ search: 'ball', first: 100 })

    assert.ok(page.totalCount > 0, 'the dataset should contain "ball"')
    for (const node of nodes(page)) {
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
    for (const node of nodes(page)) {
      assert.ok(
        node.city === 'oslo' || /oslo/i.test(node.comments ?? ''),
        `sighting ${node.id} matched without "oslo"`,
      )
    }
  })

  // Countries the search finds for a word, with how many sightings each.
  async function countries(search: string) {
    const data = await execute<{
      sightings: { countryCounts: { value: string; count: number }[] }
    }>(
      `query ($search: String) {
        sightings(search: $search, first: 1) { countryCounts { value count } }
      }`,
      { search },
    )
    return new Map(
      data.sightings.countryCounts.map(({ value, count }) => [value, count]),
    )
  }

  for (const search of ['us', 'usa']) {
    it(`finds the U.S. sightings for "${search}"`, async () => {
      assert.ok((await countries(search)).get('us')! > 60000)
    })
  }

  for (const search of ['gb', 'uk', 'england']) {
    it(`finds the British sightings, not Ukraine, for "${search}"`, async () => {
      const found = await countries(search)
      assert.ok(found.get('gb')! > 2000)
      assert.equal(found.get('ua'), undefined)
    })
  }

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
    const page = await sightings({ filter: { shape: ['light'] }, first: 50 })

    assert.ok(page.edges.length > 0)
    for (const node of nodes(page)) {
      assert.equal(node.shape?.toLowerCase(), 'light')
    }
  })

  for (const sort of [
    'DATE_DESC',
    'DATE_ASC',
    'POSTED_DESC',
    'CITY_ASC',
    'SHAPE_ASC',
  ] as const) {
    it(`gives the same order paging as in one big page (${sort})`, async () => {
      const onePage = await sightings({ sort, first: 60 })
      const paged = allNodes(await loadPages({ sort, first: 20 }, 3))

      assert.deepEqual(ids(paged), ids(nodes(onePage)))
      assert.equal(new Set(ids(paged)).size, paged.length, 'no duplicates')

      // The pages are the same as one big page, so check that it is sorted
      // too. ISO 8601 strings sort the same as the dates they describe.
      if (sort === 'DATE_ASC' || sort === 'DATE_DESC') {
        const dates = paged.map((node) => node.datetime ?? '')
        const sorted = [...dates].sort()
        if (sort === 'DATE_DESC') sorted.reverse()
        assert.deepEqual(dates, sorted)
      }
    })
  }

  // Compares every page of one country with the same order straight from
  // SQL, with missing values last. Exact equality also rules out duplicates,
  // skipped sightings and missing values in the wrong place.
  for (const sort of ['CITY_ASC', 'SHAPE_ASC'] as const) {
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
        [FIXTURE_COUNTRY],
      )
      // If the data changes, fail here rather than pass without testing the
      // paging or the missing values.
      assert.ok(
        expected.length > FIXTURE_PAGE_SIZE,
        'the fixture should span several pages',
      )

      const pages = await loadPages({
        sort,
        filter: { country: [FIXTURE_COUNTRY] },
        first: FIXTURE_PAGE_SIZE,
      })
      // No sighting is missing a city, so only the shape sort can check this.
      if (sort === 'SHAPE_ASC') {
        assert.ok(
          pages
            .slice(0, -1)
            .some((page) => page.edges.at(-1)?.node.shape === null),
          'a page should end on a sighting without a shape',
        )
      }
      assert.deepEqual(
        allNodes(pages).map(({ id, city, shape, comments }) => ({
          id,
          city,
          shape,
          comments,
        })),
        expected.map((row) => ({
          id: String(row.id),
          city: row.city,
          shape: row.shape,
          comments: row.comments,
        })),
      )
    })
  }

  // NUFORC posted reports in batches, up to 1,510 on one day, so small
  // pages end in the middle of a run of equal submission dates.
  it('pages through sightings submitted on the same date in id order', async () => {
    const onePage = nodes(await sightings({ sort: 'POSTED_DESC', first: 100 }))
    const paged = ids(
      allNodes(await loadPages({ sort: 'POSTED_DESC', first: 7 }, 15)),
    )

    assert.deepEqual(paged.slice(0, 100), ids(onePage))
    assert.equal(new Set(paged).size, paged.length, 'no duplicates')

    let ties = 0
    for (const [index, node] of onePage.slice(1).entries()) {
      const previous = onePage[index]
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
    const pages = await loadPages({ filter: { shape: ['cigar'] }, first: 100 })
    const last = pages.at(-1)

    assert.equal(pages[0].totalCountCapped, false)
    assert.ok(
      last && last.edges.length > 0,
      'the last page should not be empty',
    )
    assert.equal(allNodes(pages).length, pages[0].totalCount)
  })
})

describe(
  '"On this day" against the real database',
  { skip: !hasDatabase },
  () => {
    type OnThisDay = { count: number; sightings: Node[] }
    const onThisDay = async (month: number, day: number) => {
      // Each date is cached for an hour, so ask the database every time.
      clearOnThisDayCache()
      const data = await execute<{ onThisDay: OnThisDay }>(
        `query ($month: Int!, $day: Int!) {
        onThisDay(month: $month, day: $day) {
          count
          sightings { id datetime datePosted city shape comments }
        }
      }`,
        { month, day },
      )
      return data.onThisDay
    }

    // 29 February only exists in leap years, and 1 January and 31 December
    // are the edges of the year.
    for (const [month, day] of [
      [1, 1],
      [2, 29],
      [7, 4],
      [12, 31],
    ]) {
      it(`matches MONTH() and DAY() of the date (${month}/${day})`, async () => {
        // The query reads the generated columns, so compare it with the
        // functions they are generated from.
        const onDate =
          'MONTH(SIGHTING_DATETIME) = ? AND DAY(SIGHTING_DATETIME) = ?'
        const [[counts], [oldest]] = await Promise.all([
          pool.query<RowDataPacket[]>(
            `SELECT COUNT(*) AS total FROM UFO_SIGHTINGS WHERE ${onDate}`,
            [month, day],
          ),
          pool.query<RowDataPacket[]>(
            `SELECT UFO_SIGHTING_ID AS id FROM UFO_SIGHTINGS
           WHERE ${onDate} AND COMMENTS IS NOT NULL AND COMMENTS <> ''
           ORDER BY SIGHTING_DATETIME, UFO_SIGHTING_ID LIMIT 3`,
            [month, day],
          ),
        ])
        const result = await onThisDay(month, day)

        assert.ok(result.count > 0, `the dataset should have ${month}/${day}`)
        assert.equal(result.count, Number(counts[0].total))
        assert.deepEqual(
          ids(result.sightings),
          oldest.map((row) => String(row.id)),
        )
      })
    }

    it('reads the month and day index instead of the whole table', async () => {
      // Explains the exact SQL the query sends. A filter the index can't
      // serve, or a database without migration 010, fails here. MySQL also
      // uses the index for MONTH() and DAY() of the date, since they match
      // the generated columns, so those don't fail.
      const query = mock.method(pool, 'query')
      try {
        await onThisDay(7, 4)
      } finally {
        query.mock.restore()
      }
      const sent = query.mock.calls.map(
        (call) => call.arguments as unknown as [string, unknown[]],
      )
      assert.equal(sent.length, 2, 'the count and the sightings')

      for (const [sql, params] of sent) {
        const [plan] = await pool.query<RowDataPacket[]>(
          `EXPLAIN ${sql}`,
          params,
        )
        const sightingsTable = plan.find((row) => row.table === 's')
        assert.equal(sightingsTable?.key, 'IDX_SIGHTINGS_MONTH_DAY', sql)
      }
    })
  },
)
