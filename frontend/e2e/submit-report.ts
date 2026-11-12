import { expect, type Page } from '@playwright/test'

/**
 * Submits a sighting through the form, so the browser gets a user key and
 * owns the new report. Pages only the owner can open, like editing, need
 * one. Expects mockGraphql to be set up on the page.
 */
export async function submitReport(page: Page, city: string, datetime: string) {
  await page.goto('./#/submit')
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
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sighting submitted' }),
  ).toBeVisible()
}
