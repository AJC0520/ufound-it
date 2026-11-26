import { expect, test, type Page } from '@playwright/test'
import { mockSightings } from '../src/tests/mock-sightings'
import { formatLocation } from '../src/utils/format-sighting'
import { answerOnce, mockGraphql } from './mock-graphql'

function locationOf(city: string) {
  const sighting = mockSightings.find((s) => s.city === city)
  if (!sighting) throw new Error(`No fixture for ${city}`)
  return formatLocation(sighting)
}

// The result titles in the order the list shows them.
function resultTitles(page: Page) {
  return page.locator('.sighting-list__item h3')
}

test.beforeEach(async ({ page }) => {
  await mockGraphql(page)
  await page.goto('./')
  // Wait for the first page, so each test's requests are its own.
  await expect(page.getByText('Showing 2 of 12 results')).toBeVisible()
})

test('search, filter, sort, load more, open a sighting and go back', async ({
  page,
}) => {
  const search = page.getByRole('searchbox', { name: 'Search sightings' })
  const country = page.getByRole('button', { name: 'Country All' })
  const sort = page.getByRole('combobox', { name: 'Sort by' })

  // "over" is in the comments of four fixtures.
  await search.fill('over')
  await expect(page.getByText('Showing 2 of 4 results')).toBeVisible()
  await expect(page).toHaveURL(/[?&]q=over/)

  // Three of them are in Norway. The list shows country names, the URL
  // and the API use codes.
  await country.click()
  await page.getByRole('checkbox', { name: 'Norway (3)' }).click()
  await expect(page).toHaveURL(/[?&]country=no/)
  await expect(page.getByText('Showing 2 of 3 results')).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Remove Country: Norway' }),
  ).toBeVisible()

  await sort.selectOption({ label: 'Oldest first' })
  await expect(page).toHaveURL(/[?&]sort=date-asc/)
  await expect(resultTitles(page)).toHaveText([
    locationOf('Oslo'),
    locationOf('Trondheim'),
  ])

  await page.getByRole('button', { name: 'Load more' }).click()
  await expect(page.getByText('3 results', { exact: true })).toBeVisible()
  await expect(resultTitles(page)).toHaveText([
    locationOf('Oslo'),
    locationOf('Trondheim'),
    locationOf('Bergen'),
  ])
  // Every match is shown, so there is nothing more to load.
  await expect(page.getByRole('button', { name: 'Load more' })).toBeHidden()

  // Bergen came with the second page.
  await page.getByRole('link', { name: locationOf('Bergen') }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: locationOf('Bergen') }),
  ).toBeVisible()
  await expect(page.getByText('Object kept changing shape')).toBeVisible()
  await expect(page.getByText('changing', { exact: true })).toBeVisible()

  await page.getByRole('link', { name: 'Back to results' }).click()
  await expect(search).toHaveValue('over')
  const selectedCountry = page.getByRole('button', {
    name: 'Country 1 selected',
  })
  await expect(selectedCountry).toBeVisible()
  await selectedCountry.click()
  await expect(page.getByRole('checkbox', { name: 'Norway (3)' })).toBeChecked()
  await expect(sort).toHaveValue('date-asc')
  await expect(resultTitles(page).first()).toHaveText(locationOf('Oslo'))
})

test('a search with no matches says so', async ({ page }) => {
  await page
    .getByRole('searchbox', { name: 'Search sightings' })
    .fill('no such sighting')

  await expect(page.getByText('0 results', { exact: true })).toBeVisible()
  // Only the start, so rewording the advice after it doesn't break this.
  await expect(page.getByText(/^No sightings match/)).toBeVisible()
  await expect(resultTitles(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Load more' })).toBeHidden()
})

test('a backend error shows a message, and retrying recovers', async ({
  page,
}) => {
  await answerOnce(page, 'Sightings', {
    status: 500,
    json: { errors: [{ message: 'Internal server error' }] },
  })
  await page.getByRole('searchbox', { name: 'Search sightings' }).fill('over')

  // The only alert on the page, so no other part failed along with it.
  const alert = page.getByRole('alert')
  await expect(alert).toContainText('Could not load sightings')
  await expect(resultTitles(page)).toHaveCount(0)

  await alert.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('Showing 2 of 4 results')).toBeVisible()
  await expect(page.getByRole('alert')).toBeHidden()
})

// The URL follows the search box in a React transition, a moment later.
// The box once showed the URL, so fast typing lost letters.
test('keeps every letter when typing fast', async ({ page }) => {
  const search = page.getByRole('searchbox', { name: 'Search sightings' })
  await search.click()
  await page.keyboard.type('the bright light over trondheim norway')

  await expect(search).toHaveValue('the bright light over trondheim norway')
  await expect(page).toHaveURL(/[?&]q=the\+bright\+light\+over\+trondheim/)
})
