import { rename, writeFile } from 'node:fs/promises'
import { cpus, platform, release } from 'node:os'
import { parseArgs } from 'node:util'
import { mock } from 'node:test'
import mysql, { type RowDataPacket } from 'mysql2/promise'
import type { SightingsArgs } from './db/sighting-search.ts'

const { values } = parseArgs({
  options: {
    help: { type: 'boolean' },
    inspect: { type: 'boolean' },
    setup: { type: 'boolean' },
    'read-only-source': { type: 'boolean' },
    source: { type: 'string' },
    database: { type: 'string' },
    scale: { type: 'string', default: '10' },
    samples: { type: 'string', default: '5' },
    'later-page': { type: 'string', default: '2' },
    scenario: { type: 'string', multiple: true },
    sort: { type: 'string', multiple: true },
    output: { type: 'string', default: 'search-benchmark.json' },
  },
})

const help = `Search benchmark (MySQL 8.0.18+, existing mysql2/tsx dependencies).
Run from the repository root with backend/.env loaded:
  npx tsx --env-file=backend/.env backend/src/benchmark-search.ts [options]

  --inspect                  Read source version and row count (no writes)
  --setup                    Create a NEW isolated database and copy the dataset
  --read-only-source         Allow measuring the source without fixture setup
  --source NAME              Source database (default: DB_NAME)
  --database NAME            Target; must end in _benchmark and differ from source
  --scale N                  Sighting copies for setup (default: 10)
  --samples N                Measured samples after one warmup (default: 5)
  --later-page N             Later page to measure (default: 2, page size: 20)
  --scenario NAME            Only this scenario (repeatable; default: all seven)
  --sort NAME                Only this sort (repeatable; default: all five)
  --output PATH              JSON results and plans (default: search-benchmark.json)

Setup never drops databases or modifies the source. It refuses existing targets.
Credentials come only from DB_HOST, DB_PORT, DB_USER and DB_PASSWORD.
Run setup separately for scale 1 and 10, then benchmark each target.
`

function integer(text: string, name: string, min: number, max: number) {
  const value = Number(text)
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} must be an integer between ${min} and ${max}.`)
  }
  return value
}

function identifier(name: string) {
  if (!/^[a-zA-Z0-9_]+$/.test(name)) throw new Error('Invalid database name.')
  return mysql.escapeId(name)
}

function connectionOptions(database: string) {
  return {
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database,
    dateStrings: true,
    decimalNumbers: true,
    connectTimeout: 10000,
  }
}

async function inspect(source: string) {
  const connection = await mysql.createConnection(connectionOptions(source))
  try {
    const [version] = await connection.query<RowDataPacket[]>(
      'SELECT VERSION() AS version',
    )
    const [rows] = await connection.query<RowDataPacket[]>(
      'SELECT COUNT(*) AS rowsCount FROM UFO_SIGHTINGS',
    )
    console.log(
      JSON.stringify({
        source,
        version: version[0].version,
        rows: rows[0].rowsCount,
      }),
    )
  } finally {
    await connection.end()
  }
}

async function setup(source: string, target: string, scale: number) {
  const connection = await mysql.createConnection(connectionOptions(source))
  const sourceId = identifier(source)
  const targetId = identifier(target)
  const tableColumns: Record<string, RowDataPacket[]> = {}
  try {
    const [existing] = await connection.query<RowDataPacket[]>(
      'SELECT SCHEMA_NAME FROM information_schema.SCHEMATA WHERE SCHEMA_NAME = ?',
      [target],
    )
    if (existing.length)
      throw new Error('Target already exists; choose a new benchmark database.')
    await connection.query(`CREATE DATABASE ${targetId}`)
    for (const table of ['LOCATIONS', 'SHAPES', 'UFO_SIGHTINGS']) {
      const tableId = mysql.escapeId(table)
      await connection.query(
        `CREATE TABLE ${targetId}.${tableId} LIKE ${sourceId}.${tableId}`,
      )
      const [columns] = await connection.query<RowDataPacket[]>(
        `SHOW COLUMNS FROM ${targetId}.${tableId}`,
      )
      tableColumns[table] = columns
    }
    await connection.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ')
    await connection.query('START TRANSACTION WITH CONSISTENT SNAPSHOT')
    for (const [table, primaryKey] of [
      ['LOCATIONS', 'LOCATION_ID'],
      ['SHAPES', 'SHAPE_ID'],
      ['UFO_SIGHTINGS', 'UFO_SIGHTING_ID'],
    ]) {
      const tableId = mysql.escapeId(table)
      const columns = tableColumns[table]
      const names = columns.map((column) =>
        mysql.escapeId(String(column.Field)),
      )
      const selected = columns.map((column) =>
        column.Field === 'CREATED_BY_USER_ID'
          ? 'NULL AS CREATED_BY_USER_ID'
          : mysql.escapeId(String(column.Field)),
      )
      let lastId = -2147483649
      while (true) {
        const [rows] = await connection.query<RowDataPacket[]>(
          `SELECT ${selected.join(', ')} FROM ${sourceId}.${tableId}
           WHERE ${mysql.escapeId(primaryKey)} > ?
           ORDER BY ${mysql.escapeId(primaryKey)} LIMIT 1000`,
          [lastId],
        )
        if (!rows.length) break
        await connection.query(
          `INSERT INTO ${targetId}.${tableId} (${names.join(', ')}) VALUES ?`,
          [
            rows.map((row) =>
              columns.map((column) => row[String(column.Field)]),
            ),
          ],
        )
        lastId = Number(rows.at(-1)![primaryKey])
      }
    }
    const columns = tableColumns.UFO_SIGHTINGS
    const names = columns.map((column) => mysql.escapeId(String(column.Field)))
    const [[base]] = await connection.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS rowsCount, MAX(UFO_SIGHTING_ID) AS maxId FROM ${targetId}.UFO_SIGHTINGS`,
    )
    const stride = Number(base.maxId)
    if (
      !base.rowsCount ||
      !Number.isSafeInteger(stride) ||
      stride <= 0 ||
      stride * scale > 2147483647
    ) {
      throw new Error(
        'Source is empty or scaled IDs exceed the INT primary key.',
      )
    }
    for (let copy = 1; copy < scale; copy++) {
      const fields = columns.map((column) =>
        column.Field === 'UFO_SIGHTING_ID'
          ? `UFO_SIGHTING_ID + ${copy * stride}`
          : mysql.escapeId(String(column.Field)),
      )
      await connection.query(
        `INSERT INTO ${targetId}.UFO_SIGHTINGS (${names.join(', ')})
         SELECT ${fields.join(', ')} FROM ${targetId}.UFO_SIGHTINGS WHERE UFO_SIGHTING_ID <= ?`,
        [stride],
      )
    }
    await connection.commit()
    for (const table of ['LOCATIONS', 'SHAPES', 'UFO_SIGHTINGS']) {
      await connection.query(
        `ANALYZE TABLE ${targetId}.${mysql.escapeId(table)}`,
      )
    }
    console.log(
      JSON.stringify({
        source,
        target,
        scale,
        sourceRows: base.rowsCount,
        targetRows: Number(base.rowsCount) * scale,
      }),
    )
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    await connection.end()
  }
}

type Statement = {
  kind: 'total' | 'shape-facet' | 'country-facet' | 'page'
  sql: string
  params: unknown[]
  ms: number
}
type Measurement = {
  scenario: string
  sort: SightingsArgs['sort']
  page: number
  totalCount: number
  totalCountCapped: boolean
  samples: { wallMs: number; statements: Statement[] }[]
  plans?: {
    kind: Statement['kind']
    sql: string
    params: unknown[]
    json: unknown
    analyze: unknown
  }[]
}

const scenarios: { name: string; args: SightingsArgs }[] = [
  { name: 'all', args: {} },
  { name: 'broad-word', args: { search: 'light' } },
  { name: 'narrow-word', args: { search: 'hovering' } },
  { name: 'city-prefix', args: { search: 'phoenix' } },
  { name: 'selective-country', args: { filter: { country: ['no'] } } },
  {
    name: 'word-and-country',
    args: { search: 'light', filter: { country: ['no'] } },
  },
  { name: 'no-matches', args: { search: 'zzzzqqqq-no-such-word' } },
]

const sorts = [
  'DATE_DESC',
  'DATE_ASC',
  'POSTED_DESC',
  'CITY_ASC',
  'SHAPE_ASC',
] as const

function percentile(samples: number[], fraction: number) {
  const sorted = [...samples].sort((left, right) => left - right)
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)]
}

function summarize(entry: Measurement) {
  return {
    ...entry,
    p50WallMs: percentile(
      entry.samples.map((sample) => sample.wallMs),
      0.5,
    ),
    p95WallMs: percentile(
      entry.samples.map((sample) => sample.wallMs),
      0.95,
    ),
    queryTimings: (
      ['total', 'shape-facet', 'country-facet', 'page'] as const
    ).flatMap((kind) => {
      const timings = entry.samples.flatMap((sample) =>
        sample.statements
          .filter((statement) => statement.kind === kind)
          .map((statement) => statement.ms),
      )
      return timings.length
        ? [
            {
              kind,
              p50Ms: percentile(timings, 0.5),
              p95Ms: percentile(timings, 0.95),
            },
          ]
        : []
    }),
  }
}

async function benchmark(
  target: string,
  samples: number,
  laterPage: number,
  output: string,
) {
  for (const name of values.scenario ?? []) {
    if (!scenarios.some((scenario) => scenario.name === name))
      throw new Error(`Unknown scenario: ${name}`)
  }
  for (const sort of values.sort ?? []) {
    if (!sorts.some((known) => known === sort))
      throw new Error(`Unknown sort: ${sort}`)
  }
  const selectedScenarios = scenarios.filter(
    (scenario) => !values.scenario || values.scenario.includes(scenario.name),
  )
  const selectedSorts = sorts.filter(
    (sort) => !values.sort || values.sort.includes(sort),
  )
  process.env.DB_NAME = target
  const { pool } = await import('./db/pool.ts')
  const { findSightings, clearSightingsFacetCache } =
    await import('./db/sighting-search.ts')
  const query = pool.query.bind(pool)
  const measurements: Measurement[] = []
  const skipped: {
    scenario: string
    sort: SightingsArgs['sort']
    page: number
    reason: string
  }[] = []
  let statements: Statement[] = []
  const capture = mock.method(
    pool,
    'query',
    async (...args: Parameters<typeof pool.query>) => {
      const sql = typeof args[0] === 'string' ? args[0] : args[0].sql
      const started = performance.now()
      const result = await query(...args)
      statements.push({
        kind: sql.includes('SELECT COUNT(*) AS total')
          ? 'total'
          : sql.includes('GROUP BY sh.NAME')
            ? 'shape-facet'
            : sql.includes('GROUP BY l.COUNTRY')
              ? 'country-facet'
              : 'page',
        sql,
        params: Array.isArray(args[1]) ? args[1] : [],
        ms: performance.now() - started,
      })
      return result
    },
  )
  try {
    const [[version]] = await query<RowDataPacket[]>(
      'SELECT VERSION() AS version',
    )
    const [[counts]] = await query<RowDataPacket[]>(
      `SELECT COUNT(*) AS rowsCount,
         (SELECT COUNT(*) FROM LOCATIONS) AS locationsCount,
         (SELECT COUNT(*) FROM SHAPES) AS shapesCount FROM UFO_SIGHTINGS`,
    )
    const [variables] = await query<RowDataPacket[]>(
      "SHOW VARIABLES WHERE Variable_name IN ('innodb_buffer_pool_size', 'sort_buffer_size', 'tmp_table_size', 'max_heap_table_size')",
    )
    const indexes: Record<string, RowDataPacket[]> = {}
    for (const table of ['UFO_SIGHTINGS', 'LOCATIONS', 'SHAPES']) {
      const [rows] = await query<RowDataPacket[]>(
        `SHOW INDEX FROM ${mysql.escapeId(table)}`,
      )
      indexes[table] = rows
    }
    const result = {
      recordedAt: new Date().toISOString(),
      revision: process.env.BENCHMARK_REVISION ?? null,
      database: target,
      rows: Number(counts.rowsCount),
      locations: Number(counts.locationsCount),
      shapes: Number(counts.shapesCount),
      mysqlVersion: version.version,
      client: {
        node: process.version,
        platform: platform(),
        release: release(),
        cpu: cpus()[0]?.model,
      },
      variables,
      indexes,
      settings: {
        samples,
        warmups: 1,
        laterPage,
        first: 20,
        facetCache: 'cleared before each first page',
        scenarios: selectedScenarios,
        sorts: selectedSorts,
      },
      completedCombinations: 0,
      totalCombinations: selectedScenarios.length * selectedSorts.length,
      timingsComplete: false,
      measurements,
      skipped,
      plansComplete: false,
    }
    async function checkpoint() {
      await writeFile(
        `${output}.tmp`,
        `${JSON.stringify(
          { ...result, measurements: measurements.map(summarize) },
          null,
          2,
        )}\n`,
      )
      await rename(`${output}.tmp`, output)
    }
    await checkpoint()
    console.log(
      `Starting ${result.totalCombinations} combinations on ${target} (${result.rows} sightings); saving to ${output}`,
    )
    for (const scenario of selectedScenarios) {
      for (const sort of selectedSorts) {
        const byPage = new Map<number, Measurement>()
        for (let sample = -1; sample < samples; sample++) {
          clearSightingsFacetCache()
          const args: SightingsArgs = { ...scenario.args, sort, first: 20 }
          const seen = new Set<string>()
          const loaded: string[] = []
          let after: string | null = null
          let initialCount:
            { totalCount: number; totalCountCapped: boolean } | undefined
          for (let page = 1; page <= laterPage; page++) {
            statements = []
            const started = performance.now()
            // The app asks for the filter counts, which only run when asked
            // for, so the timing includes them as before (#307).
            const result = await findSightings(
              { ...args, after },
              { startCounts: true },
            )
            await Promise.all([result.shapeCounts(), result.countryCounts()])
            const wallMs = performance.now() - started
            const count = {
              totalCount: result.totalCount,
              totalCountCapped: result.totalCountCapped,
            }
            if (
              initialCount &&
              JSON.stringify(count) !== JSON.stringify(initialCount)
            ) {
              throw new Error('Count changed across cursor pages.')
            }
            initialCount = count
            if (
              page > 1 &&
              statements.some((statement) => statement.kind === 'total')
            ) {
              throw new Error('Later page executed the total-count query.')
            }
            for (const edge of result.edges) {
              if (seen.has(edge.node.id))
                throw new Error('Duplicate sighting across cursor pages.')
              seen.add(edge.node.id)
              loaded.push(edge.node.id)
            }
            if (sample >= 0 && (page === 1 || page === laterPage)) {
              const measurement = byPage.get(page) ?? {
                scenario: scenario.name,
                sort,
                page,
                ...count,
                samples: [],
              }
              measurement.samples.push({ wallMs, statements })
              byPage.set(page, measurement)
            }
            if (!result.pageInfo.hasNextPage) {
              if (page < laterPage && sample === 0) {
                skipped.push({
                  scenario: scenario.name,
                  sort,
                  page: laterPage,
                  reason: `Exhausted at page ${page}`,
                })
              }
              break
            }
            after = result.pageInfo.endCursor
          }
          if (sample === -1) {
            const whole = await findSightings({ ...args, first: 100 })
            const prefix = loaded.slice(0, 100)
            if (
              JSON.stringify(prefix) !==
              JSON.stringify(
                whole.edges.slice(0, prefix.length).map((edge) => edge.node.id),
              )
            ) {
              throw new Error(
                'Cursor pages differ from a single page in the same sort.',
              )
            }
          }
        }
        measurements.push(...byPage.values())
        result.completedCombinations++
        await checkpoint()
        console.log(
          `[${result.completedCombinations}/${result.totalCombinations}; ${result.totalCombinations - result.completedCombinations} left] ${scenario.name} ${sort}: ${[
            ...byPage.values(),
          ]
            .map(
              (entry) =>
                `page ${entry.page} p50=${percentile(
                  entry.samples.map((sample) => sample.wallMs),
                  0.5,
                ).toFixed(1)}ms`,
            )
            .join(', ')} - saved`,
        )
      }
    }
    result.timingsComplete = true
    await checkpoint()
    let capturedPages = 0
    for (const measurement of result.measurements) {
      measurement.plans = []
      for (const statement of measurement.samples[0].statements) {
        const [json] = await query<RowDataPacket[]>(
          `EXPLAIN FORMAT=JSON ${statement.sql}`,
          statement.params,
        )
        const [analyze] = await query<RowDataPacket[]>(
          `EXPLAIN ANALYZE ${statement.sql}`,
          statement.params,
        )
        measurement.plans.push({
          kind: statement.kind,
          sql: statement.sql,
          params: statement.params,
          json: JSON.parse(String(Object.values(json[0])[0])),
          analyze: analyze.map((row) => Object.values(row)[0]),
        })
        await checkpoint()
      }
      capturedPages++
      console.log(
        `[plans ${capturedPages}/${measurements.length}] ${measurement.scenario} ${measurement.sort} page ${measurement.page} - saved`,
      )
    }
    result.plansComplete = true
    await checkpoint()
    console.log(`Results and query plans written to ${output}`)
  } finally {
    capture.mock.restore()
    await pool.end()
  }
}

async function main() {
  if (values.help) {
    console.log(help)
    return
  }
  const source = values.source ?? process.env.DB_NAME
  if (!source)
    throw new Error('Load DB_NAME from backend/.env or provide --source.')
  identifier(source)
  if (values.inspect) {
    await inspect(source)
    return
  }
  const target = values.database
  if (
    !target ||
    ((!target.endsWith('_benchmark') ||
      target.toLowerCase() === source.toLowerCase()) &&
      !(values['read-only-source'] && !values.setup && target === source))
  ) {
    throw new Error(
      'Provide a separate --database ending in _benchmark, or explicitly use --read-only-source to measure the source.',
    )
  }
  identifier(target)
  if (values.setup) {
    await setup(source, target, integer(values.scale!, 'scale', 1, 100))
  } else {
    await benchmark(
      target,
      integer(values.samples!, 'samples', 1, 100),
      integer(values['later-page']!, 'later-page', 2, 100),
      values.output!,
    )
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Benchmark failed.')
  process.exitCode = 1
})
