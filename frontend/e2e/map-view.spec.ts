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
