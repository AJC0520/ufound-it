import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import {
  countLocations,
  countSightingsOf,
  deleteUser,
  hasDatabase,
} from './database'
import { blockExternalServices, resultCount } from './real-backend'

// Writes to the real database, and cleans up through it, since the
// anonymous user the submission creates can't be deleted through the API.
test.skip(
  !hasDatabase,
  'Needs the database settings in backend/.env or E2E_DB_ENV_FILE',
)

// Places that are in the dataset already, so submitting and editing adds
// no location that would be left behind. In Sweden, away from the
// Norwegian and American sightings the other tests count, in case they are
// ever run side by side.
const CITIES = ['stockholm', 'kalmar']

test.beforeEach(async ({ page }) => {
  await blockExternalServices(page)
})

// Runs after a failed test too, so it never leaves a user or sighting.
test.afterEach(async ({ page }) => {
  const key = await page.evaluate(() => localStorage.getItem('auth_key'))
  if (key) expect(await deleteUser(key)).toBe(true)
})

test('submit a sighting, find it, edit it and delete it again', async ({
  page,
}) => {
  // One made-up word, so a search finds this sighting and nothing else.
  const word = `e2etest${randomUUID().replaceAll('-', '')}`
  const locationsBefore = await countLocations(CITIES, 'se')
  const main = page.getByRole('main')

  await page.goto('./#/submit')
  // The shapes come from the API, and the select waits for them.
  await expect(page.getByLabel('Shape')).toBeEnabled()
  await page.getByLabel('Date and time').fill('2024-03-10T21:15')
  await page.getByLabel('Shape').selectOption('light')
  await page.getByLabel(/^Duration/).fill('2')
  const manualMode = page.getByRole('button', { name: 'Type it in' })
  if (await manualMode.isVisible()) await manualMode.click()
  await page.getByLabel(/^City/).fill('Stockholm')
  await page.getByLabel(/^Country/).fill('Sweden')
  await page.getByLabel('Latitude').fill('59.33')
  await page.getByLabel('Longitude').fill('18.07')
  await page.getByLabel('Description').fill(`End-to-end test ${word}.`)
  await page.getByRole('button', { name: 'Submit sighting' }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sighting submitted' }),
  ).toBeVisible()
  const key = await page.evaluate(() => localStorage.getItem('auth_key'))
  expect(key).toBeTruthy()
  expect(await countSightingsOf(key!)).toBe(1)

  await page.getByRole('link', { name: 'View your sighting' }).click()
  // The backend stores places in lowercase, as the dataset has them.
  await expect(
    main.getByRole('heading', { level: 1, name: 'stockholm, Sweden' }),
  ).toBeVisible()
  await expect(main.getByText('User submitted')).toBeVisible()
  await expect(main.getByText(`End-to-end test ${word}.`)).toBeVisible()

  // The search index has it as soon as it is saved.
  await page.goto(`./#/?q=${word}`)
  await expect.poll(() => resultCount(page)).toBe(1)
  await page.getByRole('link', { name: 'stockholm, Sweden' }).click()

  await main.getByRole('link', { name: 'Edit sighting', exact: true }).click()
  await expect(page.getByLabel(/^City/)).toHaveValue('stockholm')
  await page.getByLabel(/^City/).fill('Kalmar')
  await page.getByLabel('Latitude').fill('56.66')
  await page.getByLabel('Longitude').fill('16.36')
  await page.getByLabel('Description').fill(`Edited end-to-end test ${word}.`)
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(main.locator('#profile-feedback')).toHaveText(
    'Your sighting was updated.',
  )
  await expect(main.getByText(`Edited end-to-end test ${word}.`)).toBeVisible()

  // A new user has only this sighting on the profile.
  await main
    .getByRole('button', { name: 'Delete sighting in kalmar, Sweden' })
    .click()
  const dialog = page.getByRole('dialog', { name: 'Delete this sighting?' })
  await dialog.getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(main.locator('#profile-feedback')).toHaveText(
    'Your sighting was deleted.',
  )

  await page.goto(`./#/?q=${word}`)
  await expect.poll(() => resultCount(page)).toBe(0)
  expect(await countSightingsOf(key!)).toBe(0)
  expect(await countLocations(CITIES, 'se')).toBe(locationsBefore)
})
