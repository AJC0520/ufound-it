import { expect, test, type Locator, type Page } from '@playwright/test'
import { mockGraphql } from './mock-graphql'

test.beforeEach(async ({ page }) => {
  await mockGraphql(page)
  await page.goto('./')
  await expect(page.getByText('Showing 2 of 12 results')).toBeVisible()
})

// The Favorite button of a result, which is called just that. `exact`, so it
// is not taken for Unfavorite.
const favoriteButton = (scope: Locator | Page) =>
  scope.getByRole('button', { name: 'Favorite', exact: true })

test('favorites from the list and the detail page, and finds them on the profile after a reload', async ({
  page,
}) => {
  const requests: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('/project2/graphql')) {
      requests.push(request.postDataJSON().operationName)
    }
  })
  const results = page.locator('.sighting-list__item')
  const listTitle = (index: number) =>
    results.nth(index).locator('h3').innerText()
  const firstTitle = await listTitle(0)
  const secondTitle = await listTitle(1)

  // From the list. The browser has no key, so a user is made first.
  const first = favoriteButton(results.nth(0))
  await expect(first).toHaveAttribute('aria-pressed', 'false')
  await first.click()
  await expect(first).toHaveAttribute('aria-pressed', 'true')
  expect(requests).toContain('CreateAnonymousUser')
  // The list was not fetched again for the button to change. The page was
  // loaded before the requests were recorded, so there should be none.
  expect(requests).not.toContain('Sightings')
  // Called Favorite, and described by which sighting it is.
  await expect(first).toHaveAccessibleDescription(firstTitle)

  // From the detail page, with the keyboard only.
  await results.nth(1).getByRole('link', { name: secondTitle }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: secondTitle }),
  ).toBeVisible()
  const detailButton = favoriteButton(page)
  await expect(detailButton).toHaveAttribute('aria-pressed', 'false')
  await detailButton.focus()
  // A press while the one before is still on its way is ignored, on purpose,
  // so each waits for the answer. A person is slower than that anyway.
  const press = (key: string, operation: string) =>
    Promise.all([
      page.waitForResponse(
        (response) =>
          response.request().postDataJSON()?.operationName === operation,
      ),
      page.keyboard.press(key),
    ])
  await press('Enter', 'FavoriteSighting')
  await expect(detailButton).toHaveAttribute('aria-pressed', 'true')
  await press('Space', 'UnfavoriteSighting')
  await expect(detailButton).toHaveAttribute('aria-pressed', 'false')
  await press('Enter', 'FavoriteSighting')
  await expect(detailButton).toHaveAttribute('aria-pressed', 'true')

  // On the profile, the most recently saved first, and still there after a
  // reload.
  await page
    .getByRole('banner')
    .getByRole('link', { name: 'Profile', exact: true })
    .click()
  const favorites = page.getByRole('region', { name: 'Favorites' })
  await expect(favorites.getByRole('heading', { level: 3 })).toHaveText([
    secondTitle,
    firstTitle,
  ])
  await page.reload()
  await expect(favorites.getByRole('heading', { level: 3 })).toHaveText([
    secondTitle,
    firstTitle,
  ])

  // And back on the list, they are still pressed, since the server says so.
  await page.goto('./')
  await expect(page.getByText('Showing 2 of 12 results')).toBeVisible()
  await expect(favoriteButton(results.nth(0))).toHaveAttribute(
    'aria-pressed',
    'true',
  )
})

test('removes a favorite from the profile with the keyboard, and focus stays on the page', async ({
  page,
}) => {
  const results = page.locator('.sighting-list__item')
  const firstTitle = await results.nth(0).locator('h3').innerText()
  const secondTitle = await results.nth(1).locator('h3').innerText()
  await favoriteButton(results.nth(0)).click()
  await favoriteButton(results.nth(1)).click()
  await expect(favoriteButton(results.nth(1))).toHaveAttribute(
    'aria-pressed',
    'true',
  )

  await page
    .getByRole('banner')
    .getByRole('link', { name: 'Profile', exact: true })
    .click()
  const favorites = page.getByRole('region', { name: 'Favorites' })
  await expect(favorites.getByRole('heading', { level: 3 })).toHaveText([
    secondTitle,
    firstTitle,
  ])

  const unfavorite = favorites.getByRole('button', { name: 'Unfavorite' })
  await unfavorite.first().focus()
  await page.keyboard.press('Enter')

  // Gone at once, and focus is on the heading of the list, not lost.
  await expect(favorites.getByRole('heading', { level: 3 })).toHaveText([
    firstTitle,
  ])
  await expect(
    page.getByRole('heading', { level: 2, name: 'Favorites' }),
  ).toBeFocused()

  // Removing the last one leaves a message instead of an empty list.
  await unfavorite.first().focus()
  await page.keyboard.press('Enter')
  await expect(favorites.getByText(/haven't saved any favorites/)).toBeVisible()
})
