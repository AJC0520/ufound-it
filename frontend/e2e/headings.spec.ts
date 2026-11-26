import { expect, test } from '@playwright/test'
import { mockGraphql } from './mock-graphql'

// The front page's splash heading is display type with its own tighter
// spacing, so only the page headings below are checked. The search page's
// results heading is an h2 under it, but is as large as a page heading.
const pages = [
  { name: 'search page', path: './', heading: 'Sightings', level: 2 },
  {
    name: 'detail page',
    path: './#/sightings/3',
    heading: 'Oslo, Norway',
    level: 1,
  },
  {
    name: 'submit page',
    path: './#/submit',
    heading: 'Report a sighting',
    level: 1,
  },
]

// The heading sizes change at these widths, so each is checked.
const viewports = [
  { label: 'desktop', width: 1280, height: 800 },
  { label: 'phone', width: 375, height: 812 },
]

// Lines closer together than the text is tall overlap once a long
// heading, like a sighting's location, wraps.
for (const { name, path, heading: headingName, level } of pages) {
  for (const viewport of viewports) {
    test(`${name} heading lines do not overlap (${viewport.label})`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport)
      await mockGraphql(page)
      await page.goto(path)

      const heading = page.getByRole('heading', {
        level,
        name: headingName,
      })
      await expect(heading).toBeVisible()
      const { fontSize, lineHeight } = await heading.evaluate((element) => {
        const style = getComputedStyle(element)
        return {
          fontSize: parseFloat(style.fontSize),
          lineHeight: parseFloat(style.lineHeight),
        }
      })
      expect(lineHeight).toBeGreaterThanOrEqual(fontSize)
    })
  }
}
