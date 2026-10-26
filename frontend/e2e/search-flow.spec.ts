import { expect, test, type Page } from '@playwright/test'
import { mockSightings } from '../src/tests/mock-sightings'
import { formatLocation } from '../src/utils/format-sighting'
import { mockGraphql } from './mock-graphql'

function locationOf(city: string) {
  const sighting = mockSightings.find((s) => s.city === city)
  if (!sighting) throw new Error(`No fixture for ${city}`)
  return formatLocation(sighting)
}

// The result titles in the order the list shows them.
function resultTitles(page: Page) {
  return page.locator('.sighting-list__item h2')
}

test.beforeEach(async ({ page }) => {
  await mockGraphql(page)
  await page.goto('./')
  // Wait for the first page, so each test's requests are its own.
  await expect(page.getByText('Showing 5 of 12 results')).toBeVisible()
})

// TODO: choose a filter in this flow once the filter controls (#87) are
// merged. The search page has no filters yet.
test('search, sort, load more, open a sighting and go back', async ({
  page,
}) => {
  const search = page.getByRole('searchbox', { name: 'Search sightings' })
  const sort = page.getByRole('combobox', { name: 'Sort by' })

  // "light" matches six fixtures, by shape or in the comments.
  await search.fill('light')
  await expect(page.getByText('Showing 5 of 6 results')).toBeVisible()
  await expect(page).toHaveURL(/[?&]q=light/)

  await sort.selectOption({ label: 'Oldest first' })
  await expect(page).toHaveURL(/[?&]sort=date-asc/)
  await expect(resultTitles(page)).toHaveText([
    locationOf('Phoenix'),
    locationOf('Toronto'),
    locationOf('Oslo'),
    locationOf('Las Vegas'),
    locationOf('Trondheim'),
  ])

  await page.getByRole('button', { name: 'Load more' }).click()
  await expect(page.getByText('6 results', { exact: true })).toBeVisible()
  await expect(resultTitles(page)).toHaveCount(6)
  await expect(resultTitles(page).last()).toHaveText(locationOf('Tromsø'))
  // Every match is shown, so there is nothing more to load.
  await expect(page.getByRole('button', { name: 'Load more' })).toBeHidden()

  // Tromsø came with the second page.
  await page.getByRole('link', { name: locationOf('Tromsø') }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: locationOf('Tromsø') }),
  ).toBeVisible()
  await expect(page.getByText('Red sphere moving against')).toBeVisible()
  await expect(page.getByText('sphere', { exact: true })).toBeVisible()

  await page.getByRole('link', { name: 'Back to results' }).click()
  await expect(search).toHaveValue('light')
  await expect(sort).toHaveValue('date-asc')
  await expect(resultTitles(page).first()).toHaveText(locationOf('Phoenix'))
})

test('a search with no matches says so', async ({ page }) => {
  await page
    .getByRole('searchbox', { name: 'Search sightings' })
    .fill('no such sighting')

  await expect(page.getByText('0 results', { exact: true })).toBeVisible()
  await expect(
    page.getByText('No sightings match your search.', { exact: false }),
  ).toBeVisible()
  await expect(resultTitles(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Load more' })).toBeHidden()
})

test('a backend error shows a message, and retrying recovers', async ({
  page,
}) => {
  // Routes added later run first, so this fails only the next request
  // and the retry reaches the normal mock.
  await page.route(
    '**/project2/graphql',
    (route) =>
      route.fulfill({
        status: 500,
        json: { errors: [{ message: 'Internal server error' }] },
      }),
    { times: 1 },
  )
  await page.getByRole('searchbox', { name: 'Search sightings' }).fill('light')

  const alert = page.getByRole('alert')
  await expect(alert).toContainText('Could not load sightings')
  await expect(resultTitles(page)).toHaveCount(0)

  await alert.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('Showing 5 of 6 results')).toBeVisible()
  await expect(page.getByRole('alert')).toBeHidden()
})
