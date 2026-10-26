import { expect, test } from '@playwright/test'
import { mockSightings } from '../src/tests/mock-sightings'
import { mockGraphql } from './mock-graphql'

test('front page shows sightings', async ({ page }) => {
  await mockGraphql(page)
  await page.goto('./')

  await expect(
    page.getByRole('heading', { level: 1, name: 'Sightings' }),
  ).toBeVisible()
  await expect(page.getByText(`${mockSightings.length} results`)).toBeVisible()
  await expect(page.locator('.sighting-list__item')).toHaveCount(
    mockSightings.length,
  )
})
