import assert from 'node:assert/strict'
import { describe, it, mock } from 'node:test'
import { pool } from '../db/pool.ts'
import type { User } from '../db/users.ts'
import {
  calls,
  fakePlaces,
  resetBetweenTests,
  run,
  server,
  sightingRow,
} from './helpers.ts'

resetBetweenTests()

describe('sightingClusters', () => {
  const CLUSTERS = `
    query ($search: String, $filter: SightingFilter, $zoom: Int!, $bounds: MapBounds) {
      sightingClusters(search: $search, filter: $filter, zoom: $zoom, bounds: $bounds) {
        latitude longitude count sightingId city state country exact
      }
    }`

  // Always answers with the rows, also though the SQL has COUNT(*) in it,
  // which fakeDatabase takes for the list's count query.
  function fakeClusters(rows: unknown[]) {
    mock.method(pool, 'query', (sql: string, params: unknown[] = []) => {
      const places = fakePlaces(sql)
      if (places) return places
      calls.push({ sql, params })
      return Promise.resolve([rows])
    })
  }

  it('returns cluster counts, positions and pin-place fields', async () => {
    // MySQL gives COUNT and AVG as strings or BigInts, and ids as numbers.
    fakeClusters([
      {
        count: '3',
        latitude: '63.4',
        longitude: '10.4',
        sightingId: 7,
        city: 'Trondheim',
        state: null,
        country: 'no',
        exact: 1,
      },
    ])
    const { sightingClusters } = await run(CLUSTERS, { zoom: 4 })

    assert.deepEqual(sightingClusters, [
      {
        latitude: 63.4,
        longitude: 10.4,
        count: 3,
        sightingId: '7',
        city: 'Trondheim',
        state: null,
        country: 'no',
        exact: true,
      },
    ])
  })

  it('names a group after the busiest place in the country most of it is in', async () => {
    fakeClusters([
      {
        count: 398,
        latitude: '41.88',
        longitude: '-87.63',
        sightingId: 7,
        city: 'Chicago',
        state: 'il',
        country: 'us',
        exact: 0,
      },
    ])
    const { sightingClusters } = await run(CLUSTERS, { zoom: 4 })
    assert.deepEqual(sightingClusters[0], {
      latitude: 41.88,
      longitude: -87.63,
      count: 398,
      sightingId: '7',
      city: 'Chicago',
      state: 'il',
      country: 'us',
      exact: false,
    })
    const { sql } = calls[0]
    assert.match(
      sql,
      /PARTITION BY p\.cellLatitude, p\.cellLongitude, pl\.COUNTRY/,
    )
    assert.match(
      sql,
      /ORDER BY locationId IS NULL, countryCount DESC, count DESC,\s+locationId/,
    )
    assert.match(sql, /p\.placeRank = 1/)
  })

  // Sorting every sighting by its distance to the group's centre took a
  // zoomed-out view from 0.24 s to 4.2 s (#318).
  it('reads the sightings once and sorts no single sightings', async () => {
    fakeClusters([])
    await run(CLUSTERS, { zoom: 3 })

    const { sql } = calls[0]
    assert.equal(sql.match(/FROM UFO_SIGHTINGS/g)?.length, 1)
    assert.doesNotMatch(sql, /POW\(/)
    assert.match(sql, /GROUP BY cellLatitude, cellLongitude, locationId/)
  })

  it('groups in cells that are 64 px wide at the zoom level', async () => {
    fakeClusters([])
    await run(CLUSTERS, { zoom: 2 })
    await run(CLUSTERS, { zoom: 3 })

    // 360 degrees are 256 * 2^zoom px wide, so a cell is 360 / 2^(zoom + 2).
    assert.deepEqual(calls[0].params, [22.5, 22.5, 1000])
    assert.deepEqual(calls[1].params, [11.25, 11.25, 1000])
  })

  it('only counts sightings with a position, inside the bounds', async () => {
    fakeClusters([])
    const bounds = { south: 50, west: 0, north: 70, east: 20 }
    await run(CLUSTERS, { zoom: 5, bounds })

    const { sql, params } = calls[0]
    assert.match(sql, /s\.LATITUDE IS NOT NULL/)
    assert.match(sql, /s\.LATITUDE BETWEEN \? AND \?/)
    const [south, north, west, east] = params.slice(2, 6) as number[]
    // Widened to whole cells, so they hold the area that was asked for.
    assert.ok(south <= 50 && north >= 70 && west <= 0 && east >= 20)
    assert.ok(north - south < 50 + 2 * 2.8125 && east - west < 20 + 2 * 2.8125)
  })

  it('widens the bounds to whole cells, so a zoomed-in view still holds its sightings', async () => {
    fakeClusters([])
    // Seattle, a view about 100 m wide at the deepest zoom, as the map asks
    // for it. Rounded to whole hundredths of a degree it would hold nothing.
    const [lat, lon] = [47.606389, -122.330833]
    const bounds = {
      south: 47.6063,
      west: -122.3309,
      north: 47.6065,
      east: -122.3307,
    }
    await run(CLUSTERS, { zoom: 18, bounds })

    const [south, north, west, east] = calls[0].params.slice(2, 6) as number[]
    assert.ok(south <= lat && lat <= north, 'latitude is inside')
    assert.ok(west <= lon && lon <= east, 'longitude is inside')
    // On the grid of cells, so a cell is never cut in two.
    const cell = 360 / 2 ** 20
    for (const edge of [south, north, west, east]) {
      assert.equal(edge / cell, Math.round(edge / cell))
    }
  })

  it('applies the same search and filters as the list', async () => {
    fakeClusters([])
    await run(CLUSTERS, {
      search: 'oslo',
      filter: { shape: 'light', country: 'no' },
      zoom: 5,
    })

    const { sql, params } = calls[0]
    assert.match(
      sql,
      /JOIN \(.*\) matches ON matches\.id = s\.UFO_SIGHTING_ID/s,
    )
    assert.match(sql, /sh\.NAME IN \(\?\)/)
    assert.match(sql, /l\.COUNTRY IN \(\?\)/)
    assert.ok(params.includes('light') && params.includes('no'))
    assert.ok(params.includes(1))
  })

  it('rejects a negative zoom', async () => {
    fakeClusters([])
    const response = await server.executeOperation({
      query: CLUSTERS,
      variables: { zoom: -1 },
    })
    assert.equal(response.body.kind, 'single')
    const { errors } = response.body.singleResult
    assert.equal(errors?.[0].extensions?.code, 'BAD_USER_INPUT')
    assert.equal(calls.length, 0)
  })

  it('answers the same request from memory, until a different one is made', async () => {
    fakeClusters([{ count: 1, latitude: 1, longitude: 2, sightingId: 3 }])
    await run(CLUSTERS, { zoom: 3 })
    await run(CLUSTERS, { zoom: 3 })
    assert.equal(calls.length, 1)

    await run(CLUSTERS, { zoom: 4 })
    assert.equal(calls.length, 2)
  })
})

describe('map groups after saving a sighting', () => {
  const owner: User = { id: 41, createdAt: '2026-01-01T00:00:00.000Z' }
  const input = {
    datetime: '2024-03-10T21:15',
    city: 'Oslo',
    state: null,
    country: 'no',
    shape: 'light',
    durationSeconds: 90,
    comments: 'Seen over the fjord.',
    latitude: 59.9,
    longitude: 10.7,
  }
  const CLUSTERS = `{
    sightingClusters(zoom: 4, bounds: { south: 50, west: 0, north: 70, east: 20 }) { count }
  }`
  const saved = { ...sightingRow(1), createdByUserId: owner.id }

  // Counts the map's trips to the database, and answers the edit's
  // ownership check and the save's transaction like MySQL would.
  function fakeMapAndSave() {
    let mapQueries = 0
    mock.method(pool, 'query', (sql: string) => {
      if (sql.includes('FROM SHAPES'))
        return Promise.resolve([[{ value: saved.shape }]])
      if (!sql.includes('placeRank')) return Promise.resolve([[saved]])
      mapQueries += 1
      return Promise.resolve([
        [{ count: mapQueries, latitude: 60, longitude: 10 }],
      ])
    })
    mock.method(pool, 'getConnection', async () => ({
      beginTransaction: async () => {},
      query: async (sql: string) => {
        if (sql.includes('FOR UPDATE')) return [[{ UFO_SIGHTING_ID: 1 }]]
        if (sql.startsWith('SELECT LOCATION_ID')) return [[{ LOCATION_ID: 7 }]]
        if (sql.startsWith('SELECT SHAPE_ID')) return [[{ SHAPE_ID: 3 }]]
        if (sql.startsWith('INSERT INTO UFO_SIGHTINGS'))
          return [{ insertId: 1 }]
        if (sql.startsWith('UPDATE UFO_SIGHTINGS')) return [{ affectedRows: 1 }]
        return [[saved]]
      },
      commit: async () => {},
      rollback: async () => {},
      release: () => {},
    }))
    return () => mapQueries
  }

  for (const { name, mutation, variables } of [
    {
      name: 'creating',
      mutation: `mutation ($input: CreateSightingInput!) {
        createSighting(input: $input) { id }
      }`,
      variables: { input },
    },
    {
      name: 'editing',
      mutation: `mutation ($id: ID!, $input: CreateSightingInput!) {
        updateSighting(id: $id, input: $input) { id }
      }`,
      variables: { id: '1', input },
    },
  ]) {
    it(`groups the same map area again after ${name} a sighting`, async () => {
      const mapQueries = fakeMapAndSave()
      await run(CLUSTERS)
      // The same area again comes from the cache.
      await run(CLUSTERS)
      assert.equal(mapQueries(), 1)

      await run(mutation, variables, owner)
      const { sightingClusters } = await run(CLUSTERS)

      assert.equal(mapQueries(), 2)
      assert.deepEqual(sightingClusters, [{ count: 2 }])
    })
  }
})
