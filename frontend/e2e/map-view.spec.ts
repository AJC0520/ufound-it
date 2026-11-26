import { expect, test, type Page } from '@playwright/test'
import { mockGraphql } from './mock-graphql'
import { submitReport } from './submit-report'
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
  // The map's heading sits under the splash heading, the page's only h1.
  await expect(
    page.getByRole('heading', { level: 2, name: 'Sightings' }),
  ).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1)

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
  await expect(page.locator('.sighting-list__item h3')).toHaveText([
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

test('draws a group that cannot be split as a stack, and says why', async ({
  page,
}) => {
  await mockOneGroup(page, true)
  await page.getByRole('button', { name: 'Map' }).click()

  await expect(page.locator('.cluster-marker')).toHaveClass(
    /cluster-marker--stack/,
  )
  // The key under the map says what each kind of circle does.
  await expect(
    page.getByRole('list', { name: 'Map key' }).getByRole('listitem'),
  ).toHaveText([
    /Group: press to zoom in/,
    /Same place: press to see a list/,
    /One sighting/,
  ])
})

test('draws a group that zooming in can split as a plain circle', async ({
  page,
}) => {
  await mockOneGroup(page, false)
  await page.getByRole('button', { name: 'Map' }).click()

  const marker = page.locator('.cluster-marker')
  await expect(marker).toBeVisible()
  await expect(marker).not.toHaveClass(/cluster-marker--stack/)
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
  await expect(page.locator('.sighting-list__item h3')).toHaveText([
    'Oslo, Norway',
  ])
  // Focus is on the results, not lost with the map.
  await expect(
    page.getByRole('heading', { name: 'Sightings', level: 2 }),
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

test('highlights a group and its card when the mouse is on the group', async ({
  page,
}) => {
  await mockOneGroup(page, false)
  await page.getByRole('button', { name: 'Map' }).click()

  const marker = page.locator('.cluster-marker').first()
  const card = page.getByRole('button', { name: /Europe · 3 sightings/ })
  await marker.hover()
  await expect(marker).toHaveClass(/cluster-marker--highlighted/)
  await expect(card).toHaveAttribute('data-highlighted', 'true')

  await page.mouse.move(0, 0)
  await expect(marker).not.toHaveClass(/cluster-marker--highlighted/)
  await expect(card).toHaveAttribute('data-highlighted', 'false')
})

// Leaves only the London sighting on the map, so its dot covers nothing
// else and is a single sighting with a preview.
async function showOnlyLondon(page: Page) {
  await page.getByRole('button', { name: 'Map' }).click()
  await expect(page.locator('.cluster-marker').first()).toBeVisible()
  await page.getByRole('button', { name: 'Country All' }).click()
  await page.getByRole('checkbox', { name: /United Kingdom \(\d+\)/ }).click()
  await expect(page.getByText('1 sighting in this area')).toBeVisible()
}

// Counts the preview requests, so a test can tell that nothing was fetched
// before the sighting was hovered. Added after mockGraphql, so it runs first.
async function countPreviewRequests(page: Page) {
  const count = { value: 0 }
  await page.route('**/project2/graphql', (route) => {
    const { operationName } = route.request().postDataJSON() as {
      operationName: string
    }
    if (operationName === 'SightingPreview') count.value++
    return route.fallback()
  })
  return count
}

test('previews a single sighting on hover, and the preview opens it', async ({
  page,
}) => {
  const requests = await countPreviewRequests(page)
  await showOnlyLondon(page)
  expect(requests.value).toBe(0)

  await page.locator('.cluster-marker').hover()
  const preview = page.getByRole('link', { name: /London, United Kingdom/ })
  await expect(preview).toBeVisible()
  await expect(preview).toContainText('Jan 22, 2010 · disk')
  await expect(preview).toContainText('Metallic disk reflecting the sunrise')
  expect(requests.value).toBe(1)

  // The pointer can move from the dot onto the card without it closing.
  await preview.hover()
  await preview.click()
  await expect(page).toHaveURL(/sightings\/7/)
})

test('keeps the preview open when the pointer jumps from the dot onto it', async ({
  page,
}) => {
  // Tall enough for the whole card to be on screen, or the move would
  // leave the window, which rightly closes it.
  await page.setViewportSize({ width: 1280, height: 1200 })
  await showOnlyLondon(page)
  await page.locator('.cluster-marker').hover()
  const preview = page.locator('.sighting-preview')
  await expect(preview).toBeVisible()

  // One move, as a quick hand does, so the card is entered before the dot
  // is left. Then longer than the close delay, which must not apply.
  const box = (await preview.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.waitForTimeout(500)
  await expect(preview).toBeVisible()
})

test('closes the preview when the pointer leaves', async ({ page }) => {
  await showOnlyLondon(page)
  await page.locator('.cluster-marker').hover()
  const preview = page.locator('.sighting-preview')
  await expect(preview).toBeVisible()

  await page.mouse.move(0, 0)
  await expect(preview).toHaveCount(0)
})

test('previews a single sighting when its card in the list is focused', async ({
  page,
}) => {
  await showOnlyLondon(page)
  await page.getByRole('button', { name: /1 sighting/ }).focus()

  await expect(page.locator('.sighting-preview')).toContainText('London')
  await expect(page.locator('.cluster-marker')).toHaveClass(
    /cluster-marker--highlighted/,
  )
})

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true })

  test('the first tap previews, the card opens the sighting', async ({
    page,
  }) => {
    await showOnlyLondon(page)
    await page.locator('.cluster-marker').tap()

    const preview = page.getByRole('link', { name: /London, United Kingdom/ })
    await expect(preview).toBeVisible()
    await expect(page).not.toHaveURL(/sightings\//)

    // Longer than a mouse's close delay. The tap swaps the dot's icon, and
    // the mouseout that follows used to close the card here.
    await page.waitForTimeout(500)
    await expect(preview).toBeVisible()

    await preview.tap()
    await expect(page).toHaveURL(/sightings\/7/)
  })

  test('tapping the map beside the preview closes it', async ({ page }) => {
    await showOnlyLondon(page)
    await page.locator('.cluster-marker').tap()
    const preview = page.locator('.sighting-preview')
    await expect(preview).toBeVisible()

    // Beside the dot, on the same line, so on the map and on screen but
    // not on the card, which opens above or below the dot.
    const dot = (await page.locator('.cluster-marker').boundingBox())!
    await page.touchscreen.tap(dot.x - 160, dot.y + dot.height / 2)
    await expect(preview).toHaveCount(0)
  })
})

test('keeps where the map is in the URL, so a link opens the same view', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Map' }).click()
  const zoomOut = page.getByRole('button', { name: 'Zoom out' })
  await expect(zoomOut).toBeDisabled()
  // The whole world is where the map starts anyway, so nothing is kept.
  await expect(page).not.toHaveURL(/zoom=/)
  await page.getByRole('button', { name: 'Zoom in' }).click()
  await expect(zoomOut).toBeEnabled()
  await expect(page).toHaveURL(/[?&]zoom=[\d.]+&lat=-?[\d.]+&lng=-?[\d.]+/)

  // A new visit with the same link, as when it is shared.
  const link = page.url()
  await page.goto('about:blank')
  await page.goto(link)
  await expect(page.locator('.cluster-marker').first()).toBeVisible()
  await expect(zoomOut).toBeEnabled()
})

test('a map area without a map view starts the map at the area', async ({
  page,
}) => {
  await page.goto('./#/?view=map&area=51.5068,-0.1283,51.5078,-0.1273')
  await expect(page.locator('.cluster-marker').first()).toBeVisible()
  await expect(page.getByRole('button', { name: 'Zoom out' })).toBeEnabled()
})

// Back to the map without loading the page again, so Apollo's cache is
// kept and a stale map answer would show.
test.describe('after saving a sighting', () => {
  test('a new sighting shows on the same map when going back', async ({
    page,
  }) => {
    await page.getByRole('button', { name: 'Map' }).click()
    await expect(page.getByText('12 sightings in this area')).toBeVisible()

    await submitReport(page, 'Trondheim', '2024-03-10T21:15', {
      fromBanner: true,
    })
    await page.goBack()

    await expect(page).toHaveURL(/view=map/)
    await expect(page.getByText('13 sightings in this area')).toBeVisible()
  })

  test('an edited sighting moves to its new group on the same map', async ({
    page,
  }) => {
    await page.getByRole('button', { name: 'Map' }).click()
    await expect(page.locator('.cluster-marker').first()).toBeVisible()
    await page.getByRole('button', { name: 'Country All' }).click()
    await page.getByRole('checkbox', { name: /United Kingdom \(\d+\)/ }).click()
    await expect(page.getByText('1 sighting in this area')).toBeVisible()

    // A Norwegian report leaves this map as it is, and coming back caches
    // it again, so only the edit below can change it.
    await submitReport(page, 'Trondheim', '2024-03-10T21:15', {
      fromBanner: true,
    })
    await page.goBack()
    await expect(page.getByText('1 sighting in this area')).toBeVisible()

    await page
      .getByRole('banner')
      .getByRole('link', { name: 'Profile', exact: true })
      .click()
    await page
      .getByRole('main')
      .getByRole('link', { name: 'Edit sighting in Trondheim, Norway' })
      .click()
    await page.getByLabel(/^City/).fill('London')
    await page.getByLabel(/^Country/).fill('United Kingdom')
    await page.getByLabel('Latitude').fill('51.51')
    await page.getByLabel('Longitude').fill('-0.13')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(page.locator('#profile-feedback')).toHaveText(
      'Your sighting was updated.',
    )
    await page.goBack()
    await page.goBack()

    await expect(page).toHaveURL(/view=map/)
    await expect(page.getByText('2 sightings in this area')).toBeVisible()
  })
})
