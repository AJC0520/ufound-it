import { expect, test, type Page } from '@playwright/test'
import { mockGraphql } from './mock-graphql'

function header(page: Page) {
  const banner = page.getByRole('banner')
  return {
    home: banner.getByRole('link', { name: 'UFOund it' }),
    report: banner.getByRole('link', { name: 'Report a sighting' }),
    theme: banner.getByRole('switch', { name: 'Dark mode' }),
  }
}

async function boxOf(locator: ReturnType<Page['locator']>) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('Not rendered')
  return box
}

// The layout comes from CSS media queries, so it is checked in a real
// browser at the widths where it changes.
for (const colorScheme of ['light', 'dark'] as const) {
  test(`puts the report link and theme switch on one row at 320 px (${colorScheme})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await page.emulateMedia({ colorScheme })
    await mockGraphql(page)
    await page.goto('./')
    const { home, report, theme } = header(page)

    const homeBox = await boxOf(home)
    const reportBox = await boxOf(report)
    const themeBox = await boxOf(theme)

    // The logo has the first row, the link and the switch share the second
    // at the same height, and the rows line up at the left edge.
    expect(reportBox.y).toBeGreaterThan(homeBox.y + homeBox.height)
    expect(reportBox.y).toBe(themeBox.y)
    expect(reportBox.height).toBe(themeBox.height)
    expect(reportBox.x).toBe(homeBox.x)
    expect(reportBox.x + reportBox.width).toBeLessThan(themeBox.x)
    expect(themeBox.x + themeBox.width).toBeLessThanOrEqual(320)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320)

    // The Tab order follows the rows.
    await home.focus()
    await page.keyboard.press('Tab')
    await expect(report).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(theme).toBeFocused()
  })
}

// Just above the two-row layout, the smaller logo keeps the header from
// wrapping on its own.
for (const width of [481, 520]) {
  test(`keeps the header on one row at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 })
    await mockGraphql(page)
    await page.goto('./')
    const { home, report, theme } = header(page)

    const homeBox = await boxOf(home)
    for (const box of [await boxOf(report), await boxOf(theme)]) {
      expect(box.y).toBeLessThan(homeBox.y + homeBox.height)
    }
  })
}
