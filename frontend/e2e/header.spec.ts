import { expect, test, type Page } from '@playwright/test'
import { mockGraphql } from './mock-graphql'

function header(page: Page) {
  const banner = page.getByRole('banner')
  return {
    home: banner.getByRole('link', { name: 'UFOund it' }),
    profile: banner.getByRole('link', { name: 'Profile', exact: true }),
    report: banner.getByRole('link', { name: 'Report a sighting' }),
    theme: banner.getByRole('switch', { name: 'Dark mode' }),
  }
}

async function boxOf(locator: ReturnType<Page['locator']>) {
  const box = await locator.boundingBox()
  if (!box) throw new Error('Not rendered')
  return box
}

// Whether every part shares the logo's row.
async function expectOneRow(page: Page) {
  const { home, profile, report, theme } = header(page)
  const homeBox = await boxOf(home)
  for (const box of [
    await boxOf(profile),
    await boxOf(report),
    await boxOf(theme),
  ]) {
    expect(box.y).toBeLessThan(homeBox.y + homeBox.height)
    expect(box.y + box.height).toBeGreaterThan(homeBox.y)
  }
}

// The layout comes from CSS media queries, so it is checked in a real
// browser at the widths where it changes.
for (const colorScheme of ['light', 'dark'] as const) {
  test(`fits the header on one row at 320 px (${colorScheme})`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 320, height: 640 })
    await page.emulateMedia({ colorScheme })
    await mockGraphql(page)
    await page.goto('./')
    const { home, profile, report, theme } = header(page)

    await expectOneRow(page)
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320)
    // Only "Report" shows, but the name is still the whole action.
    await expect(report).toHaveAccessibleName('Report a sighting')
    const hidden = await boxOf(report.locator('.banner__submit-more'))
    expect(hidden.width).toBeLessThanOrEqual(1)

    await home.focus()
    await page.keyboard.press('Tab')
    await expect(profile).toBeFocused()
    await expect(page.getByRole('tooltip')).toHaveText('Your sightings')
    await page.keyboard.press('Tab')
    await expect(report).toBeFocused()
    await page.keyboard.press('Tab')
    await expect(theme).toBeFocused()
  })
}

// 480 px is the widest with the short link, and 481 to 520 px the range
// where the smaller logo keeps the full link from wrapping.
for (const width of [375, 480, 481, 520, 600, 601, 640, 641]) {
  test(`keeps the header on one row at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 640 })
    await mockGraphql(page)
    await page.goto('./')
    await expectOneRow(page)
    const { profile, report } = header(page)
    const profileBox = await boxOf(profile)
    const reportBox = await boxOf(report)
    expect(reportBox.x - profileBox.x - profileBox.width).toBeLessThanOrEqual(
      12,
    )
  })
}
