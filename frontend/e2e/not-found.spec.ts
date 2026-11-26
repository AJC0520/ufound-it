import { expect, test } from '@playwright/test'
import { mockGraphql } from './mock-graphql'

// An address that matches no route used to leave the page empty between
// the header and the footer.
test('an unknown address shows a page with a way back', async ({ page }) => {
  await mockGraphql(page)
  await page.goto('./#/sightngs/1')

  const main = page.getByRole('main')
  await expect(
    main.getByRole('heading', { level: 1, name: 'Page not found' }),
  ).toBeVisible()
  await expect(page).toHaveTitle('Page not found · UFOund it')

  await main.getByRole('link', { name: 'Search sightings' }).click()
  await expect(
    page.getByRole('heading', { level: 2, name: 'Sightings' }),
  ).toBeVisible()
})
