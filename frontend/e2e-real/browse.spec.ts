import { expect, test, type Page } from '@playwright/test'
import {
  blockExternalServices,
  optionCount,
  resultCount,
  resultSummary,
} from './real-backend'

// These tests only read, and assume only what holds for the NUFORC data:
// tens of thousands of sightings, fireballs in the United States and many
// sightings in Norway. Exact counts change as users report sightings.

// The "Sighted" dates of the results, in the order the list shows them.
function sightedDates(page: Page) {
  return page
    .locator('.sighting-list__details > div:first-child time')
    .evaluateAll((times) => times.map((time) => time.getAttribute('datetime')))
}

function isSorted(dates: (string | null)[]) {
  return dates.every(
    (date, i) => i === 0 || (dates[i - 1] ?? '') <= (date ?? ''),
  )
}

test.beforeEach(async ({ page }) => {
  await blockExternalServices(page)
  await page.goto('./')
  await expect(resultSummary(page)).toHaveText(/^Showing 10 of /)
})

test('search, filter, sort, load more, open a sighting and go back', async ({
  page,
}) => {
  const search = page.getByRole('searchbox', { name: 'Search sightings' })
  const sort = page.getByRole('combobox', { name: 'Sort by' })
  const titles = page.locator('.sighting-list__item h3')
  // The backend stops counting all sightings at 10,000 ("10,000+").
  const total = await resultCount(page)
  expect(total).toBeGreaterThanOrEqual(10_000)

  await search.fill('fireball')
  await expect(page).toHaveURL(/[?&]q=fireball/)
  await expect.poll(() => resultCount(page)).toBeLessThan(total)
  const fireballs = await resultCount(page)

  // The count next to a filter option must be what choosing it shows.
  // The backend caches it, which only goes wrong when another backend saved
  // a fireball in the United States within the hour.
  await page.getByRole('button', { name: 'Country All' }).click()
  const inUs = await optionCount(page, 'United States')
  expect(inUs).toBeGreaterThan(10)
  expect(inUs).toBeLessThan(fireballs)
  await page.getByRole('checkbox', { name: /^United States \(/ }).click()
  await expect(page).toHaveURL(/[?&]country=us/)
  await expect.poll(() => resultCount(page)).toBe(inUs)
  await page.keyboard.press('Escape')

  await sort.selectOption({ label: 'Oldest first' })
  await expect(page).toHaveURL(/[?&]sort=date-asc/)
  await expect.poll(async () => isSorted(await sightedDates(page))).toBe(true)
  const firstPage = await titles.allTextContents()

  // The second page continues the first, in the same order and without
  // repeating any sighting.
  await page.getByRole('button', { name: 'Load more' }).click()
  await expect(titles).toHaveCount(20)
  await expect(resultSummary(page)).toHaveText(/^Showing 20 of /)
  expect((await titles.allTextContents()).slice(0, 10)).toEqual(firstPage)
  expect(isSorted(await sightedDates(page))).toBe(true)
  const links = page.locator('.sighting-list__item h3 a')
  const hrefs = await links.evaluateAll((all) =>
    all.map((link) => link.getAttribute('href')),
  )
  expect(new Set(hrefs).size).toBe(20)

  // The first sighting of the second page.
  const title = (await titles.nth(10).textContent()) ?? ''
  await links.nth(10).click()
  await expect(
    page.getByRole('heading', { level: 1, name: title, exact: true }),
  ).toBeVisible()
  await expect(page).toHaveURL(/#\/sightings\/\d+/)
  await expect(page.getByText(/fireball/i).first()).toBeVisible()

  await page.getByRole('link', { name: 'Back to results' }).click()
  await expect(search).toHaveValue('fireball')
  await expect(sort).toHaveValue('date-asc')
  await expect(
    page.getByRole('button', { name: 'Remove Country: United States' }),
  ).toBeVisible()
  await expect.poll(() => resultCount(page)).toBe(inUs)
})

test('a misspelt search suggests a word that finds sightings', async ({
  page,
}) => {
  const search = page.getByRole('searchbox', { name: 'Search sightings' })
  await search.fill('trondhiem')

  await expect(
    page.getByText('No sightings match “trondhiem”. Did you mean'),
  ).toBeVisible()
  await page.getByRole('button', { name: 'trondheim' }).click()

  await expect(search).toHaveValue('trondheim')
  await expect.poll(() => resultCount(page)).toBeGreaterThan(0)
  await expect(page.locator('.sighting-list__item h3').first()).toHaveText(
    /trondheim/i,
  )
})

test('the map shows the sightings that match the filters', async ({ page }) => {
  // Tall enough for the map and the list of groups under it.
  await page.setViewportSize({ width: 1280, height: 1200 })
  const inArea = page.getByText(/^[\d,]+ sightings? in this area$/)
  const areaCount = async () =>
    Number(((await inArea.textContent()) ?? '').replace(/\D/g, ''))

  await page.getByRole('button', { name: 'Map' }).click()
  await expect(page).toHaveURL(/view=map/)
  await expect(page.locator('.cluster-marker').first()).toBeVisible()
  await expect(inArea).toBeVisible()
  const everywhere = await areaCount()
  expect(everywhere).toBeGreaterThan(10_000)

  // Not compared with the count in the filter. Sightings without a
  // position have no place on the map, and each backend caches the filter
  // counts for an hour, so a sighting saved through another backend on the
  // same database, like a local one, shows on the map first.
  await page.getByRole('button', { name: 'Country All' }).click()
  await page.getByRole('checkbox', { name: /^Norway \(/ }).click()
  await page.keyboard.press('Escape')
  await expect.poll(areaCount).toBeLessThan(everywhere)
  expect(await areaCount()).toBeGreaterThan(0)

  // Zooming into the largest group asks for the groups inside it.
  const zoomOut = page.getByRole('button', { name: 'Zoom out' })
  await expect(zoomOut).toBeDisabled()
  await page
    .locator('.cluster-list li button')
    .filter({ hasText: 'Zoom in' })
    .first()
    .click()
  await expect(zoomOut).toBeEnabled()
  await expect(page.locator('.cluster-marker').first()).toBeVisible()
  await expect(inArea).toBeVisible()
})
