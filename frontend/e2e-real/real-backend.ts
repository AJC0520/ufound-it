import { expect, type Page } from '@playwright/test'

/**
 * Blocks map tiles and Nominatim. The tests are about our own frontend,
 * API and database, and should not depend on, or add load to,
 * OpenStreetMap's servers.
 */
export async function blockExternalServices(page: Page) {
  await page.route(
    /(tile|nominatim)\.openstreetmap\.org/,
    async (route) => await route.abort(),
  )
}

// "Showing 10 of 1,234 results", or "3 results" once all are shown. A
// count the backend stops counting at ends with "+".
const SUMMARY = /^(?:Showing ([\d,]+) of )?([\d,]+)\+? results?$/

/** The line above the results that says how many there are. */
export function resultSummary(page: Page) {
  return page.locator('.sighting-results__header').getByText(SUMMARY)
}

/**
 * The number of results the list says there are. Waits for the count, so
 * it is never read while the list says "Loading…".
 */
export async function resultCount(page: Page) {
  const summary = resultSummary(page)
  await expect(summary).toBeVisible()
  const match = SUMMARY.exec((await summary.textContent()) ?? '')
  return Number(match?.[2].replaceAll(',', ''))
}

/** The number in a filter option such as "Norway (1,234)". */
export async function optionCount(page: Page, name: string) {
  const label = await page
    .getByText(new RegExp(`^${name} \\([\\d,]+\\)$`))
    .textContent()
  return Number(/\(([\d,]+)\)/.exec(label ?? '')?.[1].replaceAll(',', ''))
}
