import { expect, type Page } from '@playwright/test'

/**
 * Submits a sighting through the form, so the browser gets a user key and
 * owns the new report. Pages only the owner can open, like editing, need
 * one. Expects mockGraphql to be set up on the page. With `fromBanner` the
 * form is opened from the header link instead of loading the page again,
 * so Apollo keeps what it has cached. Ends on the new sighting's page, and
 * returns where it is, such as `#/sightings/user-13`.
 */
export async function submitReport(
  page: Page,
  city: string,
  datetime: string,
  { fromBanner = false } = {},
) {
  if (fromBanner) {
    await page
      .getByRole('banner')
      .getByRole('link', { name: 'Report a sighting' })
      .click()
    // The form loads on demand, and until then the search page and its
    // Shape filter are still on screen.
    await expect(
      page.getByRole('heading', { level: 1, name: 'Report a sighting' }),
    ).toBeVisible()
  } else {
    await page.goto('./#/submit')
  }
  await expect(page.getByLabel('Shape')).toBeEnabled()
  await page.getByLabel('Date and time').fill(datetime)
  await page.getByLabel('Shape').selectOption('light')
  await page.getByLabel(/^Duration/).fill('2')
  const manualMode = page.getByRole('button', { name: 'Type it in' })
  if (await manualMode.isVisible()) await manualMode.click()
  await page.getByLabel(/^City/).fill(city)
  await page.getByLabel(/^Country/).fill('Norway')
  await page.getByLabel('Latitude').fill('63.43')
  await page.getByLabel('Longitude').fill('10.39')
  await page.getByLabel('Description').fill(`Profile report from ${city}.`)
  await page.getByRole('button', { name: 'Submit sighting' }).click()
  // Saving opens the new sighting with a message (#304).
  await expect(page.locator('#sighting-feedback')).toHaveText(
    'Your sighting was added.',
  )
  await expect(page).toHaveURL(/#\/sightings\/[^/]+$/)
  // Where the new sighting is, such as #/sightings/90001.
  return new URL(page.url()).hash
}
