import { expect, test, type Page } from '@playwright/test'
import { mockGraphql } from './mock-graphql'

// Some privacy settings block storage, and then reading or writing it
// throws. This makes the page behave like such a browser.
test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('The operation is insecure.', 'SecurityError')
      },
    })
  })
  await mockGraphql(page)
})

test('searches without storage', async ({ page }) => {
  await page.goto('./')
  await expect(page.getByText('Showing 2 of 12 results')).toBeVisible()

  await page.getByRole('searchbox', { name: 'Search sightings' }).fill('light')
  await expect(page.getByText(/^Showing \d+ of \d+ results$/)).toBeVisible()
})

// Records the GraphQL operations the page sends, to check that no user is
// made whose key would be lost at once.
function recordOperations(page: Page) {
  const operations: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/project2/graphql')) {
      operations.push(request.postDataJSON().operationName)
    }
  })
  return operations
}

test('asks to allow site data to save a favorite', async ({ page }) => {
  await page.goto('./')
  await expect(page.getByText('Showing 2 of 12 results')).toBeVisible()
  const operations = recordOperations(page)

  const button = page
    .locator('.sighting-list__item')
    .first()
    .getByRole('button', { name: 'Favorite', exact: true })
  await button.click()
  await expect(
    page.getByRole('alert').filter({ hasText: 'blocks site data' }),
  ).toBeVisible()
  await expect(button).toHaveAttribute('aria-pressed', 'false')
  expect(operations).not.toContain('CreateAnonymousUser')
  expect(operations).not.toContain('FavoriteSighting')
})

test('asks to allow site data to report a sighting', async ({ page }) => {
  await page.goto('./#/submit')
  await expect(page.getByLabel('Shape')).toBeEnabled()
  const operations = recordOperations(page)

  await page.getByLabel('Date and time').fill('2024-05-01T22:30')
  await page.getByLabel('Shape').selectOption('light')
  await page.getByLabel(/^Duration/).fill('2')
  const manualMode = page.getByRole('button', { name: 'Type it in' })
  if (await manualMode.isVisible()) await manualMode.click()
  await page.getByLabel(/^City/).fill('Trondheim')
  await page.getByLabel(/^Country/).fill('Norway')
  await page.getByLabel('Latitude').fill('63.43')
  await page.getByLabel('Longitude').fill('10.39')
  await page.getByLabel('Description').fill('A light over the fjord.')
  await page.getByRole('button', { name: 'Submit sighting' }).click()

  await expect(
    page.getByRole('alert').filter({ hasText: 'blocks site data' }),
  ).toBeVisible()
  expect(operations).not.toContain('CreateAnonymousUser')
  expect(operations).not.toContain('CreateSighting')
})
