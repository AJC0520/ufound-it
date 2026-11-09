import { expect, test } from '@playwright/test'
import { mockGraphql } from './mock-graphql'

// The wordmark's font is served by the app. A request to Google Fonts would
// tell a third party about every visit and add two connections to set up.
const pages = [
  { name: 'search page', path: './' },
  { name: 'report page', path: './#/submit' },
  { name: 'detail page', path: './#/sightings/1' },
]

for (const { name, path } of pages) {
  test(`${name} makes no request to Google Fonts`, async ({ page }) => {
    const requested: string[] = []
    page.on('request', (request) => requested.push(request.url()))
    await mockGraphql(page)

    await page.goto(path)
    await page.evaluate(() => document.fonts.ready)

    expect(
      requested.filter((url) => /fonts\.(googleapis|gstatic)\.com/.test(url)),
    ).toEqual([])
  })
}

test('the wordmark font comes from the app and is in use', async ({ page }) => {
  const fontRequests: string[] = []
  page.on('request', (request) => {
    if (request.url().endsWith('.woff2')) fontRequests.push(request.url())
  })
  await mockGraphql(page)

  await page.goto('./')
  await page.evaluate(() => document.fonts.ready)

  // One file, from the same place as the page itself.
  expect(fontRequests).toHaveLength(1)
  expect(new URL(fontRequests[0]).origin).toBe(new URL(page.url()).origin)
  const loaded = await page.evaluate(() =>
    [...document.fonts].some(
      (font) =>
        font.family.includes('Bricolage Grotesque') && font.status === 'loaded',
    ),
  )
  expect(loaded).toBe(true)
  await expect(page.locator('.banner__title')).toHaveCSS(
    'font-family',
    /Bricolage Grotesque/,
  )
})
