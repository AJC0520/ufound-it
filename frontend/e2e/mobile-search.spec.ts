import { expect, test } from '@playwright/test'
import { mockGraphql } from './mock-graphql'

// The filters fold away and the list maps are hidden only on small
// screens, through CSS, so this runs in a real browser at phone width.
test.describe('on a phone', () => {
  test.use({ viewport: { width: 320, height: 640 } })

  test.beforeEach(async ({ page }) => {
    await mockGraphql(page)
    await page.goto('./')
    await expect(page.getByText('Showing 2 of 12 results')).toBeVisible()
  })

  test('shows the first result without scrolling past the filters', async ({
    page,
  }) => {
    await expect(page.getByRole('button', { name: 'Country All' })).toBeHidden()
    await expect(
      page.locator('.sighting-list__item h2 a').first(),
    ).toBeInViewport()
    // The list has no maps, so it loads no map tiles either.
    await expect(page.locator('.sighting-list .leaflet-container')).toHaveCount(
      0,
    )
  })

  test('opens, uses and closes the filters with the keyboard', async ({
    page,
  }) => {
    const toggle = page.getByRole('button', { name: 'Filters', exact: true })

    await page.getByRole('combobox', { name: 'Sort by' }).focus()
    await page.keyboard.press('Tab')
    await expect(toggle).toBeFocused()
    await expect(toggle).toHaveAttribute('aria-expanded', 'false')

    await page.keyboard.press('Enter')
    await expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await page.keyboard.press('Tab')
    const shape = page.getByRole('button', { name: 'Shape All' })
    await expect(shape).toBeFocused()
    await page.keyboard.press('Tab')
    const country = page.getByRole('button', { name: 'Country All' })
    await expect(country).toBeFocused()
    await page.keyboard.press('Enter')
    const norway = page.getByRole('checkbox', { name: 'Norway (4)' })
    await norway.focus()
    await page.keyboard.press('Space')
    await expect(page).toHaveURL(/[?&]country=no/)

    // Closed, the fields are gone but the active filter still shows, and
    // removing it moves focus to the toggle instead of a hidden field.
    await toggle.click()
    await expect(
      page.getByRole('button', { name: 'Country 1 selected' }),
    ).toBeHidden()
    await page.getByRole('button', { name: 'Remove Country: Norway' }).click()
    await expect(page).not.toHaveURL(/country=/)
    await expect(toggle).toBeFocused()
  })
})

test('shows the filter fields without a toggle on wide screens', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await mockGraphql(page)
  await page.goto('./')
  await expect(page.getByRole('button', { name: 'Country All' })).toBeVisible()
  await expect(
    page.getByRole('button', { name: 'Filters', exact: true }),
  ).toBeHidden()
})
