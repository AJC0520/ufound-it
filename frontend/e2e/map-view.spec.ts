import { expect, test, type Page } from '@playwright/test'
import { mockGraphql } from './mock-graphql'
import type { SightingCluster } from '../src/graphql/queries'

test.beforeEach(async ({ page }) => {
  await mockGraphql(page)
  await page.goto('./')
  await expect(page.getByText('Showing 2 of 12 results')).toBeVisible()
})

test('switches to the map and back, and keeps the choice in the URL', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Map' }).click()

  await expect(page).toHaveURL(/view=map/)
  await expect(page.locator('.cluster-marker').first()).toBeVisible()
  // Sorting only applies to the list.
  await expect(page.getByLabel('Sort by')).toHaveCount(0)
  await expect(
    page.getByRole('region', { name: /Map of sightings/ }),
  ).toBeVisible()

  await page.getByRole('button', { name: 'List' }).click()

  await expect(page).not.toHaveURL(/view=map/)
  await expect(page.getByText('Showing 2 of 12 results')).toBeVisible()
  await expect(page.getByLabel('Sort by')).toBeVisible()
})

test('shows only the sightings that match the filters', async ({ page }) => {
  await page.getByRole('button', { name: 'Map' }).click()
  await expect(page.getByText(/12 sightings in this area/)).toBeVisible()

  await page.getByRole('button', { name: 'Country All' }).click()
  await page.getByRole('checkbox', { name: /Norway \(\d+\)/ }).click()

  await expect(page.getByText(/ in this area/)).not.toHaveText(
    /12 sightings in this area/,
  )
})

test('opens a sighting from its marker, and back returns to the map', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Map' }).click()
  // Waits for the map, since a filter chosen in the same instant would
  // replace the view in the URL. A person can't be that quick.
  await expect(page.locator('.cluster-marker').first()).toBeVisible()
  // One sighting leaves one marker, so nothing overlaps it. The fixtures
  // are close enough to cover each other on a map of the whole world.
  await page.getByRole('button', { name: 'Country All' }).click()
  await page.getByRole('checkbox', { name: /United Kingdom \(\d+\)/ }).click()
  await expect(page.getByText('1 sighting in this area')).toBeVisible()
  await page.locator('.cluster-marker').click()

  await expect(page).toHaveURL(/sightings\/\d+/)
  await page.getByRole('link', { name: /back/i }).click()

  await expect(page).toHaveURL(/view=map/)
})

test('zooms with the wheel only while Ctrl is held', async ({ page }) => {
  // Tall enough that the whole map is on screen for the pointer to be over.
  await page.setViewportSize({ width: 1280, height: 1600 })
  await page.getByRole('button', { name: 'Map' }).click()
  const map = page.locator('.cluster-map')
  await expect(page.locator('.cluster-marker').first()).toBeVisible()
  const box = (await map.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  const zoomOut = page.getByRole('button', { name: 'Zoom out' })
  // It starts as far out as the map goes, where zooming out is disabled.
  await expect(zoomOut).toBeDisabled()

  // The wheel alone leaves the map and shows how to zoom it.
  await page.mouse.wheel(0, -240)
  await expect(page.getByText(/and scroll to zoom the map/)).toBeVisible()
  await expect(zoomOut).toBeDisabled()

  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -240)
  await expect(zoomOut).toBeEnabled()
  await page.keyboard.up('Control')
})

// Answers the map with one group of three sightings at the position of
// Oslo, like many reports that are placed at the centre of a town. Added
// after mockGraphql, so it runs first and other requests reach the mock.
async function mockOneGroup(
  page: Page,
  exact: boolean,
  place: Pick<SightingCluster, 'city' | 'state' | 'country'> = {
    city: 'Oslo',
    state: null,
    country: 'no',
  },
) {
  await page.route('**/project2/graphql', (route) => {
    const { operationName } = route.request().postDataJSON() as {
      operationName: string
    }
    if (operationName !== 'SightingClusters') return route.fallback()
    return route.fulfill({
      json: {
        data: {
          sightingClusters: [
            {
              __typename: 'SightingCluster',
              latitude: 59.9138688,
              longitude: 10.7522454,
              count: 3,
              sightingId: '3',
              ...place,
              exact,
            },
          ],
        },
      },
    })
  })
}

test('opens the list for a group that cannot be split, and back to the map', async ({
  page,
}) => {
  await mockOneGroup(page, true)

  await page.getByRole('button', { name: 'Map' }).click()
  await page.locator('.cluster-marker').click()

  // The list, for the area only, with a chip that says so.
  await expect(page).toHaveURL(/area=/)
  await expect(page).not.toHaveURL(/view=map/)
  await expect(page.locator('.sighting-list__item h2')).toHaveText([
    'Oslo, Norway',
  ])
  const chip = page.getByRole('button', { name: 'Remove Map area' })
  await expect(chip).toBeVisible()

  // Removing the chip shows all of them again, and focus stays on the page.
  await chip.click()
  await expect(page).not.toHaveURL(/area=/)
  await expect(page.getByText('Showing 2 of 12 results')).toBeVisible()
  await expect(
    page.getByRole('searchbox', { name: 'Search sightings' }),
  ).toBeFocused()

  // Removing the chip replaced the entry, so one step back is the map.
  await page.goBack()
  await expect(page).toHaveURL(/view=map/)
})

test('a keyboard user opens the sightings of a group through the list', async ({
  page,
}) => {
  await mockOneGroup(page, true)
  await page.getByRole('button', { name: 'Map' }).click()

  const group = page.getByRole('button', {
    name: /Europe · 3 sightings/,
  })
  await expect(group).toContainText('Show list')
  await group.focus()
  await page.keyboard.press('Enter')

  await expect(page).toHaveURL(/area=/)
  await expect(page.locator('.sighting-list__item h2')).toHaveText([
    'Oslo, Norway',
  ])
  // Focus is on the results, not lost with the map.
  await expect(
    page.getByRole('heading', { name: 'Sightings', level: 1 }),
  ).toBeFocused()
})

test('a keyboard user zooms into a group that can be split', async ({
  page,
}) => {
  await mockOneGroup(page, false)
  await page.getByRole('button', { name: 'Map' }).click()

  const group = page.getByRole('button', {
    name: /Europe · 3 sightings/,
  })
  await expect(group).toContainText('Zoom in')
  // It starts as far out as the map goes, where zooming out is disabled.
  await expect(page.getByRole('button', { name: 'Zoom out' })).toBeDisabled()
  await group.focus()
  await page.keyboard.press('Enter')

  await expect(page.getByRole('button', { name: 'Zoom out' })).toBeEnabled()
  // The buttons are replaced by the next groups, so focus moves to the list's
  // heading instead of being lost.
  await expect(
    page.getByRole('heading', { name: 'Largest groups in view' }),
  ).toBeFocused()
})

test('shows a location level that matches the map zoom', async ({ page }) => {
  await mockOneGroup(page, false, {
    city: 'Chicago',
    state: 'il',
    country: 'us',
  })
  await page.getByRole('button', { name: 'Map' }).click()

  const group = page.getByRole('button', {
    name: /North America · 3 sightings/,
  })
  await expect(group).toContainText('Zoom in')
  await group.click()

  const stateGroup = page.getByRole('button', {
    name: /Illinois · 3 sightings/,
  })
  await expect(stateGroup).toBeVisible()
  await stateGroup.click()

  await expect(
    page.getByRole('button', { name: /Chicago · 3 sightings/ }),
  ).toBeVisible()
})

test('keeps the largest-group cards the same height', async ({ page }) => {
  await page.getByRole('button', { name: 'Map' }).click()
  const cards = page.locator('.cluster-list li button')
  await expect(cards).toHaveCount(8)

  const heights = await cards.evaluateAll((elements) =>
    elements.map((element) => element.getBoundingClientRect().height),
  )
  expect(new Set(heights).size).toBe(1)
})

test('highlights a map group when its card is hovered or focused', async ({
  page,
}) => {
  await mockOneGroup(page, false)
  await page.getByRole('button', { name: 'Map' }).click()

  const card = page.getByRole('button', { name: /Europe · 3 sightings/ })
  const marker = page.locator('.cluster-marker').first()

  await card.hover()
  await expect(marker).toHaveClass(/cluster-marker--highlighted/)
  await expect(marker).toHaveCSS('outline-width', '3px')

  await page.mouse.move(0, 0)
  await expect(marker).not.toHaveClass(/cluster-marker--highlighted/)

  await card.focus()
  await expect(marker).toHaveClass(/cluster-marker--highlighted/)
})
