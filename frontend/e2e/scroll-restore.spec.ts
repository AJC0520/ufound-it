import { expect, test, type Page } from '@playwright/test'
import { mockGraphql } from './mock-graphql'

test.beforeEach(async ({ page }) => {
  await mockGraphql(page)
  await page.goto('./')
  await expect(page.getByText('Showing 2 of 12 results')).toBeVisible()
})

// Loads two more pages, so the list is longer than the first one and only
// the cache can bring it back, then opens the last sighting from the
// bottom of the page. Returns where the page was scrolled to.
async function openLastSightingFromLongList(page: Page) {
  const loadMore = page.getByRole('button', { name: 'Load more' })
  await loadMore.click()
  await expect(page.getByText('Showing 4 of 12 results')).toBeVisible()
  await loadMore.click()
  await expect(page.getByText('Showing 6 of 12 results')).toBeVisible()

  const last = page.locator('.sighting-list__item h3 a').last()
  await last.scrollIntoViewIfNeeded()
  const scrollY = await page.evaluate(() => window.scrollY)
  expect(scrollY).toBeGreaterThan(300)
  await last.click()
  await expect(page).toHaveURL(/sightings\//)
  return scrollY
}

async function expectScrolledTo(page: Page, scrollY: number) {
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeCloseTo(scrollY, -1)
}

test('the back button returns to the same place in a long list', async ({
  page,
}) => {
  const scrollY = await openLastSightingFromLongList(page)

  await page.goBack()

  await expect(page.getByText('Showing 6 of 12 results')).toBeVisible()
  await expectScrolledTo(page, scrollY)
})

test('"Back to results" returns to the same place in a long list', async ({
  page,
}) => {
  const scrollY = await openLastSightingFromLongList(page)

  await page.getByRole('link', { name: 'Back to results' }).click()

  await expect(page.getByText('Showing 6 of 12 results')).toBeVisible()
  await expectScrolledTo(page, scrollY)
})

test('a new visit to the search page starts at the top', async ({ page }) => {
  await openLastSightingFromLongList(page)

  await page.getByRole('link', { name: /UFOund it/ }).click()

  await expect(page.getByRole('heading', { name: 'Sightings' })).toBeVisible()
  await expectScrolledTo(page, 0)
})

test('going back to the map shows the same part of the world', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Map' }).click()
  await page.getByRole('button', { name: 'Country All' }).click()
  await page.getByRole('checkbox', { name: /United Kingdom \(\d+\)/ }).click()
  await expect(page.getByText('1 sighting in this area')).toBeVisible()
  const zoomOut = page.getByRole('button', { name: 'Zoom out' })
  // The map starts as far out as it goes.
  await expect(zoomOut).toBeDisabled()
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await expect(zoomOut).toBeEnabled()

  await page.locator('.cluster-marker').click()
  await expect(page).toHaveURL(/sightings\/7/)
  await page.goBack()

  await expect(page.locator('.cluster-marker')).toBeVisible()
  await expect(zoomOut).toBeEnabled()
})
