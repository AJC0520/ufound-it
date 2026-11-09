import { expect, test } from '@playwright/test'
import { mockSightings } from '../src/tests/mock-sightings'
import { tilesAround } from '../src/utils/map-tile'
import { mockGraphql } from './mock-graphql'

// Each row of the result list shows a small picture of the map made from the
// few OpenStreetMap tiles around the sighting, with a pin on its centre, not
// a Leaflet map. Leaflet fetched three or four tiles for every row, so
// scrolling through a page of results used to cost about 2 MB.
const TILE_ZOOM = 5
const WINDOW_WIDTH = 240
const WINDOW_HEIGHT = 180
const TILE = /tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png/

/** The tiles the thumbnail of each fixture sighting is made from. */
const expectedTiles = mockSightings.map((sighting) =>
  tilesAround(
    sighting.latitude!,
    sighting.longitude!,
    TILE_ZOOM,
    WINDOW_WIDTH,
    WINDOW_HEIGHT,
  ).map((tile) => tile.url),
)

/** Records the tile requests of the page. The mock blocks the real ones. */
function recordTileRequests(page: import('@playwright/test').Page) {
  const urls: string[] = []
  page.on('request', (request) => {
    if (TILE.test(request.url())) urls.push(request.url())
  })
  return urls
}

test.describe('on a desktop', () => {
  test.use({ viewport: { width: 1280, height: 900 } })

  test('shows a picture made of a few tiles per row, and no interactive map', async ({
    page,
  }) => {
    const tiles = recordTileRequests(page)
    await mockGraphql(page)
    await page.goto('./')
    await expect(page.getByText('Showing 2 of 12 results')).toBeVisible()

    await expect(page.locator('.sighting-list__item')).toHaveCount(2)
    await expect(page.locator('.map-thumbnail')).toHaveCount(2)
    await expect(page.locator('.sighting-list .leaflet-container')).toHaveCount(
      0,
    )
    // One to four tiles for each of the two rows.
    expect(tiles.length).toBeGreaterThanOrEqual(2)
    expect(tiles.length).toBeLessThanOrEqual(8)
  })

  test('asks only for the tiles around the sightings', async ({ page }) => {
    const tiles = recordTileRequests(page)
    await mockGraphql(page)
    await page.goto('./')
    await expect(page.locator('.map-thumbnail__tile').first()).toBeAttached()

    const allowed = new Set(expectedTiles.flat())
    for (const url of tiles) expect(allowed).toContain(url)
  })

  test('puts the tip of the pin on the centre of the picture', async ({
    page,
  }) => {
    await mockGraphql(page)
    await page.goto('./')
    const row = page.locator('.sighting-list__item').first()
    await expect(row.locator('.map-thumbnail__tile').first()).toBeAttached()

    const picture = await row.locator('.map-thumbnail').boundingBox()
    const pin = await row.locator('.map-thumbnail__pin').boundingBox()
    // The tip is at the bottom middle of the pin.
    expect(pin!.x + pin!.width / 2).toBeCloseTo(
      picture!.x + picture!.width / 2,
      0,
    )
    expect(pin!.y + pin!.height).toBeCloseTo(
      picture!.y + picture!.height / 2,
      0,
    )
  })

  test('loads a few tiles for each result, however far it is scrolled', async ({
    page,
  }) => {
    const tiles = recordTileRequests(page)
    await mockGraphql(page)
    await page.goto('./')
    await expect(page.getByText('Showing 2 of 12 results')).toBeVisible()

    // Pages of 2, so this goes through all 12 results.
    for (let shown = 2; shown < 12; shown += 2) {
      await page.getByRole('button', { name: 'Load more' }).click()
      await expect(page.locator('.sighting-list__item')).toHaveCount(shown + 2)
    }

    await expect(page.locator('.sighting-list__item')).toHaveCount(12)
    // Never more than the tiles the 12 thumbnails are made of.
    const total = expectedTiles.reduce((sum, urls) => sum + urls.length, 0)
    expect(tiles.length).toBeLessThanOrEqual(total)
    await expect(page.locator('.sighting-list .leaflet-container')).toHaveCount(
      0,
    )
  })

  test('credits OpenStreetMap next to the pictures', async ({ page }) => {
    await mockGraphql(page)
    await page.goto('./')

    await expect(
      page.getByRole('link', { name: 'OpenStreetMap contributors' }),
    ).toHaveAttribute('href', 'https://www.openstreetmap.org/copyright')
  })

  test('darkens the pictures in dark mode, as it does the interactive maps', async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: 'dark' })
    await mockGraphql(page)
    await page.goto('./')

    await expect(page.locator('.map-thumbnail__tiles').first()).toHaveCSS(
      'filter',
      /invert/,
    )
  })

  test('shows no pictures and loads no tiles when the user wants less data', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'connection', {
        value: { saveData: true },
      })
    })
    const tiles = recordTileRequests(page)
    await mockGraphql(page)
    await page.goto('./')
    await expect(page.getByText('Showing 2 of 12 results')).toBeVisible()

    await expect(page.locator('.map-thumbnail')).toHaveCount(0)
    await expect(
      page.getByRole('link', { name: 'OpenStreetMap contributors' }),
    ).toHaveCount(0)
    expect(tiles).toEqual([])
  })
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 360, height: 640 } })

  test('loads no tiles at all, since the rows show only text', async ({
    page,
  }) => {
    const tiles = recordTileRequests(page)
    await mockGraphql(page)
    await page.goto('./')
    await expect(page.getByText('Showing 2 of 12 results')).toBeVisible()
    await page.getByRole('button', { name: 'Load more' }).click()
    await expect(page.getByText('Showing 4 of 12 results')).toBeVisible()
    // Time for a picture to start loading if it was going to.
    await page.waitForTimeout(500)

    await expect(page.locator('.map-thumbnail__tile')).toHaveCount(0)
    expect(tiles).toEqual([])
  })
})
