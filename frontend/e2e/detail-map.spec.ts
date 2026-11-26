import { expect, test, type Locator } from '@playwright/test'
import { mockGraphql } from './mock-graphql'

/**
 * The zoom level the map shows, read from its tile URLs
 * (…/{zoom}/{x}/{y}.png). The tiles are not downloaded in the tests, but
 * Leaflet still asks for the ones of the level it shows.
 */
function zoomOf(map: Locator) {
  return map
    .locator('img.leaflet-tile')
    .evaluateAll((tiles) =>
      Math.max(
        ...tiles.map((tile) =>
          Number(
            tile.getAttribute('src')?.match(/\/(\d+)\/\d+\/\d+\.png/)?.[1],
          ),
        ),
      ),
    )
}

test('scrolling over the detail map scrolls the page, and Ctrl zooms the map', async ({
  page,
}) => {
  // Low enough that the page can scroll on past the map.
  await page.setViewportSize({ width: 1280, height: 600 })
  await mockGraphql(page)
  await page.goto('./#/sightings/3')
  const map = page.locator('.sighting-map')
  await map.scrollIntoViewIfNeeded()
  await expect.poll(() => zoomOf(map)).toBe(11)
  const box = (await map.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)

  // The wheel alone moves the page past the map and shows how to zoom it.
  const scrolled = await page.evaluate(() => window.scrollY)
  await page.mouse.wheel(0, 120)
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(scrolled)
  await expect(page.getByText(/and scroll to zoom the map/)).toBeVisible()
  expect(await zoomOf(map)).toBe(11)

  // The page moved, so the pointer is put back over the map.
  const moved = (await map.boundingBox())!
  await page.mouse.move(moved.x + moved.width / 2, moved.y + moved.height / 2)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -240)
  await expect.poll(() => zoomOf(map)).toBeGreaterThan(11)
  await page.keyboard.up('Control')
})
