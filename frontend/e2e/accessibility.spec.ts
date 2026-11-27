import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { mockPlaceSearch } from './mock-geocoding'
import { mockGraphql } from './mock-graphql'
import { submitReport } from './submit-report'

// The axe rules for WCAG 2.0, 2.1 and 2.2 at levels A and AA, the level
// the README says we aim for.
const WCAG_AA_TAGS = [
  'wcag2a',
  'wcag2aa',
  'wcag21a',
  'wcag21aa',
  'wcag22a',
  'wcag22aa',
]

// Each page in the state a user sees once it has loaded. The submit form
// is also checked with its errors showing, since those add new text and
// colours to the page. `path` is a function for pages that need setup
// first, and returns where to go once it is done.
const pages: {
  name: string
  path: string | ((page: Page) => Promise<string>)
  ready: (page: Page) => Promise<void>
}[] = [
  {
    name: 'search page',
    path: './',
    ready: (page) =>
      expect(page.getByText('Showing 2 of 12 results')).toBeVisible(),
  },
  {
    // The suggestion adds a button with its own colours under the search.
    name: 'search page with a spelling suggestion',
    path: './',
    ready: async (page) => {
      await page
        .getByRole('searchbox', { name: 'Search sightings' })
        .fill('Roswll')
      await expect(page.getByRole('button', { name: 'Roswell' })).toBeVisible()
    },
  },
  {
    // The country filter's list, open with a suggestion in its own colours.
    // On phones it is the right-hand field, so its list must stay on screen.
    name: 'search page with a country suggestion',
    path: './',
    ready: async (page) => {
      await expect(page.getByText('Showing 2 of 12 results')).toBeVisible()
      // Phones hide the filters behind a button.
      const toggle = page.getByRole('button', { name: 'Filters' })
      if (await toggle.isVisible()) await toggle.click()
      await page.getByRole('button', { name: /^Country/ }).click()
      await page.getByLabel('Find country').fill('nroway')
      await expect(page.getByRole('button', { name: 'Norway' })).toBeVisible()
    },
  },
  {
    name: 'search page as a map',
    path: './#/?view=map',
    ready: (page) =>
      expect(page.locator('.cluster-marker').first()).toBeVisible(),
  },
  {
    // The preview card adds its own colours over the map. Every group in
    // the mock is a single sighting, so the first card in the list has one.
    name: 'search page as a map with a preview',
    path: './#/?view=map',
    ready: async (page) => {
      await page.locator('.cluster-list button').first().focus()
      await expect(page.locator('.sighting-preview')).toBeVisible()
      await expect(page.locator('.sighting-preview')).not.toContainText(
        'Loading…',
      )
    },
  },
  {
    name: 'detail page',
    path: './#/sightings/3',
    ready: (page) =>
      expect(
        page.getByRole('heading', { level: 1, name: 'Oslo, Norway' }),
      ).toBeVisible(),
  },
  {
    name: 'submit page',
    path: './#/submit',
    ready: (page) => expect(page.getByLabel('Shape')).toBeEnabled(),
  },
  {
    name: 'profile page with a favorite',
    path: './',
    ready: async (page) => {
      await expect(page.getByText('Showing 2 of 12 results')).toBeVisible()
      await page
        .getByRole('button', { name: 'Favorite', exact: true })
        .first()
        .click()
      await page
        .getByRole('banner')
        .getByRole('link', { name: 'Profile', exact: true })
        .click()
      await expect(
        page
          .getByRole('region', { name: 'Favorites' })
          .getByRole('button', { name: 'Unfavorite' }),
      ).toBeVisible()
    },
  },
  {
    name: 'profile page',
    path: './#/profile',
    ready: (page) =>
      expect(
        page.getByRole('heading', { level: 1, name: 'Profile' }),
      ).toBeVisible(),
  },
  {
    // Submitting opens the new sighting with a message in its own colours.
    name: 'detail page after a new report',
    path: './#/submit',
    ready: async (page) => {
      await submitReport(page, 'Trondheim', '2024-03-10T21:15')
    },
  },
  {
    // Only the browser that submitted a sighting can edit it, so this
    // submits one first and opens the edit page of the new report.
    name: 'edit page',
    path: async (page) => {
      const sightingPath = await submitReport(
        page,
        'Trondheim',
        '2024-03-10T21:15',
      )
      return `./${sightingPath}/edit`
    },
    ready: async (page) => {
      await expect(
        page.getByRole('heading', { level: 1, name: 'Edit sighting' }),
      ).toBeVisible()
      await expect(page.getByLabel(/^City/)).toHaveValue('Trondheim')
    },
  },
  {
    // Saving an edit ends on the profile with a message in its own colours.
    name: 'profile page after an edit',
    path: async (page) => {
      const sightingPath = await submitReport(
        page,
        'Trondheim',
        '2024-03-10T21:15',
      )
      return `./${sightingPath}/edit`
    },
    ready: async (page) => {
      await expect(page.getByLabel(/^City/)).toHaveValue('Trondheim')
      await page.getByRole('button', { name: 'Save changes' }).click()
      await expect(page.locator('#profile-feedback')).toHaveText(
        'Your sighting was updated.',
      )
    },
  },
  {
    name: 'page not found',
    path: './#/no-such-page',
    ready: (page) =>
      expect(
        page.getByRole('heading', { level: 1, name: 'Page not found' }),
      ).toBeVisible(),
  },
  {
    // The suggestion adds a button with its own colours to the status line.
    name: 'submit page with a place suggestion',
    path: './#/submit',
    ready: async (page) => {
      await mockPlaceSearch(page, [])
      const search = page.getByRole('combobox', { name: 'Search for a place' })
      await search.fill('Trondhiem')
      await search.press('Enter')
      await expect(
        page.getByRole('button', { name: 'Trondheim' }),
      ).toBeVisible()
    },
  },
  {
    name: 'submit page with errors',
    path: './#/submit',
    ready: async (page) => {
      await expect(page.getByLabel('Shape')).toBeEnabled()
      await page.getByRole('button', { name: 'Submit sighting' }).click()
      await expect(page.getByRole('alert')).toBeVisible()
    },
  },
]

const viewports = [
  { label: 'desktop', width: 1280, height: 800 },
  { label: 'mobile', width: 375, height: 812 },
]

for (const { name, path, ready } of pages) {
  const pathOf = (page: Page) =>
    typeof path === 'string' ? Promise.resolve(path) : path(page)

  for (const viewport of viewports) {
    for (const colorScheme of ['light', 'dark'] as const) {
      test(`${name} has no WCAG AA violations (${viewport.label}, ${colorScheme})`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport)
        await page.emulateMedia({ colorScheme })
        await mockGraphql(page)
        await page.goto(await pathOf(page))
        await ready(page)

        const { violations } = await new AxeBuilder({ page })
          .withTags(WCAG_AA_TAGS)
          .analyze()

        // Only the rule and the elements, so a failure reads as a list of
        // what to fix instead of axe's full report.
        expect(
          violations.map((violation) => ({
            rule: violation.id,
            help: violation.help,
            elements: violation.nodes.map((node) => node.target.join(' ')),
          })),
        ).toEqual([])
      })
    }
  }

  // A <footer> inside <main> or an <article> is not a landmark, so this
  // only counts the page footer. Two would leave screen reader users
  // unsure which one ends the page.
  test(`${name} has one footer landmark`, async ({ page }) => {
    await mockGraphql(page)
    await page.goto(await pathOf(page))
    await ready(page)

    await expect(page.getByRole('contentinfo')).toHaveCount(1)
  })

  // WCAG 1.4.10 (reflow): content must fit 320 CSS px without scrolling
  // sideways, which axe does not check.
  test(`${name} fits 320 px without horizontal scrolling`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await mockGraphql(page)
    await page.goto(await pathOf(page))
    await ready(page)

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    )
    expect(overflow).toBeLessThanOrEqual(0)
  })
}
