import { expect, test } from '@playwright/test'
import { mockSightings } from '../src/tests/mock-sightings'
import { MOCK_PAGE_SIZE, mockGraphql } from './mock-graphql'

test('front page shows sightings', async ({ page }) => {
  await mockGraphql(page)
  await page.goto('./')

  await expect(
    page.getByRole('heading', { level: 2, name: 'Sightings' }),
  ).toBeVisible()
  // The splash heading is the page's only h1.
  await expect(page.getByRole('heading', { level: 1 })).toHaveAccessibleName(
    'Something up there?',
  )
  await expect(
    page.getByText(
      `Showing ${MOCK_PAGE_SIZE} of ${mockSightings.length} results`,
    ),
  ).toBeVisible()
  await expect(page.locator('.sighting-list__item')).toHaveCount(MOCK_PAGE_SIZE)
})
