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

// WCAG 2.2.2: motion that starts by itself must stop within 5 seconds, or
// have a pause button. axe cannot check this, so the animations are read
// from the page.
test('the animation stops within 5 seconds', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await mockGraphql(page)
  await page.goto('./#/sightngs/1')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Page not found' }),
  ).toBeVisible()

  const endTimes = await page
    .locator('.not-found')
    .evaluate((scene) =>
      scene
        .getAnimations({ subtree: true })
        .map((animation) => animation.effect?.getComputedTiming().endTime),
    )
  expect(endTimes.length).toBeGreaterThan(0)
  for (const endTime of endTimes) {
    expect(endTime).toBeLessThanOrEqual(5000)
  }
})
