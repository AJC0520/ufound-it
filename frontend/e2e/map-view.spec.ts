import { expect, test } from '@playwright/test'
import { mockGraphql } from './mock-graphql'

test.beforeEach(async ({ page }) => {
  await mockGraphql(page)
  await page.goto('./')
  await expect(page.getByText('Showing 2 of 12 results')).toBeVisible()
})

test('switches to the map and back, and keeps the choice in the URL', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Map' }).click()

  await expect(page).toHaveURL(/view=map/)
  await expect(page.locator('.cluster-marker').first()).toBeVisible()
  // Sorting only applies to the list.
  await expect(page.getByLabel('Sort by')).toHaveCount(0)
  await expect(
    page.getByRole('region', { name: /Map of sightings/ }),
  ).toBeVisible()

  await page.getByRole('button', { name: 'List' }).click()

  await expect(page).not.toHaveURL(/view=map/)
  await expect(page.getByText('Showing 2 of 12 results')).toBeVisible()
  await expect(page.getByLabel('Sort by')).toBeVisible()
})

test('shows only the sightings that match the filters', async ({ page }) => {
  await page.getByRole('button', { name: 'Map' }).click()
  await expect(page.getByText(/12 sightings in this area/)).toBeVisible()

  await page.getByRole('combobox', { name: 'Country' }).selectOption('no')

  await expect(page.getByText(/ in this area/)).not.toHaveText(
    /12 sightings in this area/,
  )
})

test('opens a sighting from its marker, and back returns to the map', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Map' }).click()
  // One sighting leaves one marker, so nothing overlaps it. The fixtures
  // are close enough to cover each other on a map of the whole world.
  await page.getByRole('combobox', { name: 'Country' }).selectOption('gb')
  await expect(page.getByText('1 sighting in this area')).toBeVisible()
  await page.locator('.cluster-marker').click()

  await expect(page).toHaveURL(/sightings\/\d+/)
  await page.getByRole('link', { name: /back/i }).click()

  await expect(page).toHaveURL(/view=map/)
})

test('zooms with the wheel only while Ctrl is held', async ({ page }) => {
  // Tall enough that the whole map is on screen for the pointer to be over.
  await page.setViewportSize({ width: 1280, height: 1600 })
  await page.getByRole('button', { name: 'Map' }).click()
  const map = page.locator('.cluster-map')
  await expect(page.locator('.cluster-marker').first()).toBeVisible()
  const box = (await map.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  const zoomOut = page.getByRole('button', { name: 'Zoom out' })
  // It starts as far out as the map goes, where zooming out is disabled.
  await expect(zoomOut).toBeDisabled()

  // The wheel alone leaves the map and shows how to zoom it.
  await page.mouse.wheel(0, -240)
  await expect(page.getByText(/and scroll to zoom the map/)).toBeVisible()
  await expect(zoomOut).toBeDisabled()

  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -240)
  await expect(zoomOut).toBeEnabled()
  await page.keyboard.up('Control')
})
