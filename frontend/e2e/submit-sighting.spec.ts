import { expect, test, type Locator, type Page } from '@playwright/test'
import type { CreateSightingInput } from '../src/graphql/mutations'
import { mockGeocoding, mockPlaceSearch } from './mock-geocoding'
import { answerOnce, mockGraphql } from './mock-graphql'

// Fields by their labels, as a keyboard or screen reader user finds them.
function form(page: Page) {
  return {
    datetime: page.getByLabel('Date and time'),
    city: page.getByLabel('City'),
    country: page.getByLabel('Country'),
    state: page.getByLabel('State'),
    shape: page.getByLabel('Shape'),
    duration: page.getByLabel(/^Duration/),
    durationUnit: page.getByLabel('Unit'),
    latitude: page.getByLabel('Latitude'),
    longitude: page.getByLabel('Longitude'),
    description: page.getByLabel('Description'),
    submit: page.getByRole('button', { name: 'Submit sighting' }),
  }
}

/**
 * Presses Tab until `target` has focus, which fails the test if it is
 * never reached. Counting presses would break whenever the map gains or
 * loses a focusable control.
 */
async function tabTo(page: Page, target: Locator) {
  for (let presses = 0; presses < 30; presses++) {
    if (await target.evaluate((element) => element === document.activeElement))
      return
    await page.keyboard.press('Tab')
  }
  throw new Error('Could not reach the field with Tab')
}

/**
 * Presses an arrow key on the focused map and waits until it stops moving.
 * Leaflet ignores arrow keys while the map is still moving.
 */
async function panMap(page: Page, key: string) {
  const pane = page.locator('.location-picker .leaflet-map-pane')
  const before = await pane.evaluate((element) => element.style.transform)
  await page.keyboard.press(key)
  await expect
    .poll(() => pane.evaluate((element) => element.style.transform))
    .not.toBe(before)
  // Still once the position is the same for a few frames in a row.
  await pane.evaluate(
    (element) =>
      new Promise<void>((resolve) => {
        let last = element.style.transform
        let still = 0
        const tick = () => {
          const now = element.style.transform
          still = now === last ? still + 1 : 0
          last = now
          if (still >= 5) resolve()
          else requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      }),
  )
}

// Waits for the next createSighting request and returns what it sent.
async function nextCreateInput(page: Page) {
  const request = await page.waitForRequest(
    (request) =>
      request.url().endsWith('/project2/graphql') &&
      request.postDataJSON()?.operationName === 'CreateSighting',
  )
  return (
    request.postDataJSON() as { variables: { input: CreateSightingInput } }
  ).variables.input
}

test.beforeEach(async ({ page }) => {
  await mockGraphql(page)
  await page.goto('./#/submit')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Report a sighting' }),
  ).toBeVisible()
  // The shape list comes from the API, and the select is disabled until
  // it arrives. Tab skips disabled fields.
  await expect(form(page).shape).toBeEnabled()
})

test('fill in and submit the form with the keyboard', async ({ page }) => {
  const fields = form(page)
  const requests: {
    operationName: string
    authorization: string | undefined
  }[] = []
  expect(await page.evaluate(() => localStorage.getItem('auth_key'))).toBeNull()
  page.on('request', (request) => {
    if (!request.url().endsWith('/project2/graphql')) return
    const operationName = request.postDataJSON()?.operationName
    if (
      operationName === 'CreateAnonymousUser' ||
      operationName === 'CreateSighting'
    ) {
      requests.push({
        operationName,
        authorization: request.headers().authorization,
      })
    }
  })

  // Chromium orders the parts of a datetime-local by the system language
  // (month/day/year in the US, day.month.year in Norway) and uses a
  // 12-hour or 24-hour clock to match. A date with the same day and month,
  // and a morning time, gives the same value either way. Locales that put
  // the year first, like Swedish, still differ. The year moves on to the
  // time after four digits, since the field has a max (#300).
  await fields.datetime.focus()
  await page.keyboard.type('030320031045AM')
  await expect(fields.datetime).toHaveValue('2003-03-03T10:45')

  // A closed select picks the option that starts with what is typed.
  await tabTo(page, fields.shape)
  await page.keyboard.type('sphere')
  await expect(fields.shape).toHaveValue('sphere')

  await tabTo(page, fields.duration)
  await page.keyboard.type('90')
  // The unit select comes next. A closed select picks by typed prefix.
  await tabTo(page, fields.durationUnit)
  await page.keyboard.type('sec')

  await tabTo(page, fields.city)
  await page.keyboard.type('Trondheim')

  // The country is typed by name and suggested from a list (#78).
  await tabTo(page, fields.country)
  await page.keyboard.type('norway')
  await expect(
    page.locator('#sighting-country-options option[value="Norway"]'),
  ).toHaveCount(1)
  // Only the US has states.
  await expect(fields.state).toBeHidden()

  await tabTo(page, fields.latitude)
  await page.keyboard.type('63.4305')
  await tabTo(page, fields.longitude)
  await page.keyboard.type('10.3951')
  await tabTo(page, fields.description)
  await page.keyboard.type('A red sphere hovering over the Nidaros Cathedral.')

  await tabTo(page, fields.submit)
  const sent = nextCreateInput(page)
  await page.keyboard.press('Enter')

  // The form shows country names, but the API gets the code.
  expect(await sent).toEqual({
    datetime: '2003-03-03T10:45',
    city: 'Trondheim',
    state: null,
    country: 'no',
    shape: 'sphere',
    durationSeconds: 90,
    comments: 'A red sphere hovering over the Nidaros Cathedral.',
    latitude: 63.4305,
    longitude: 10.3951,
  })

  // Saving opens the new sighting, with a message, and focus on its heading.
  const heading = page.getByRole('heading', {
    level: 1,
    name: 'Trondheim, Norway',
  })
  await expect(heading).toBeFocused()
  await expect(page.locator('#sighting-feedback')).toHaveText(
    'Your sighting was added.',
  )
  const key = await page.evaluate(() => localStorage.getItem('auth_key'))
  expect(key).toBeTruthy()
  expect(requests).toEqual([
    { operationName: 'CreateAnonymousUser', authorization: undefined },
    { operationName: 'CreateSighting', authorization: `Bearer ${key}` },
  ])

  await expect(page.getByText('User submitted')).toBeVisible()
  await expect(
    page.getByText('A red sphere hovering over the Nidaros Cathedral.'),
  ).toBeVisible()
})

test('pinning a location fills in the city, state and country', async ({
  page,
}) => {
  const lookups = await mockGeocoding(page, {
    town: 'Roswell',
    'ISO3166-2-lvl4': 'US-NM',
    country_code: 'us',
  })
  const fields = form(page)

  await page.locator('.location-picker').click()

  await expect(fields.city).toHaveValue('Roswell')
  await expect(fields.country).toHaveValue('United States')
  // The state field only appears for the US, filled with the state code.
  await expect(fields.state).toHaveValue('NM')

  // The pin also sets the coordinates, and those are what was looked up.
  await expect(fields.latitude).not.toHaveValue('')
  await expect(fields.longitude).not.toHaveValue('')
  expect(lookups).toHaveLength(1)
  expect(lookups[0].lat).toBeCloseTo(
    Number(await fields.latitude.inputValue()),
    2,
  )
  expect(lookups[0].lon).toBeCloseTo(
    Number(await fields.longitude.inputValue()),
    2,
  )
})

test('the pin can be placed with the keyboard', async ({ page }) => {
  const lookups = await mockGeocoding(page, {
    city: 'Trondheim',
    country_code: 'no',
  })
  const fields = form(page)
  const map = page.getByRole('region', {
    name: 'Choose sighting location on map',
  })
  const crosshair = page.locator('.location-picker__crosshair')
  await expect(map).toHaveAccessibleDescription(/press Enter or Space/)
  await expect(crosshair).toBeHidden()

  await tabTo(page, map)
  await expect(crosshair).toBeVisible()

  // The map starts at 20° N, 0° E. Up and right move it north-east.
  await panMap(page, 'ArrowUp')
  await panMap(page, 'ArrowRight')
  const scrolled = await page.evaluate(() => window.scrollY)
  await page.keyboard.press(' ')

  await expect(fields.city).toHaveValue('Trondheim')
  await expect(fields.country).toHaveValue('Norway')
  await expect(page.getByAltText('Selected location')).toBeVisible()
  expect(Number(await fields.latitude.inputValue())).toBeGreaterThan(20)
  expect(Number(await fields.longitude.inputValue())).toBeGreaterThan(0)
  // Space placed the pin instead of scrolling the page.
  expect(await page.evaluate(() => window.scrollY)).toBe(scrolled)
  expect(lookups).toHaveLength(1)

  // Enter works too, and focus stays on the map to try again. The same
  // spot would not be looked up twice, so the map is moved first.
  const latitude = await fields.latitude.inputValue()
  await panMap(page, 'ArrowDown')
  await page.keyboard.press('Enter')
  await expect(fields.latitude).not.toHaveValue(latitude)
  await expect.poll(() => lookups.length).toBe(2)
  await expect(map).toBeFocused()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('a partial pin keeps the fields before the map on desktop', async ({
  page,
}) => {
  await mockGeocoding(page, { country_code: 'no' })
  const map = page.locator('.location-picker')

  await map.click()

  await expect(
    page.getByRole('status').filter({ hasText: "Couldn't find the city" }),
  ).toBeVisible()
  // Every field shows on desktop, in the left column before the map.
  await expect(form(page).latitude).toBeVisible()
  const cityBeforeMap = await map.evaluate(
    (mapElement) =>
      !!(
        mapElement.compareDocumentPosition(
          document.getElementById('sighting-city')!,
        ) & Node.DOCUMENT_POSITION_PRECEDING
      ),
  )
  expect(cityBeforeMap).toBe(true)
})

// Phones show either the map or the fields, chosen with a toggle.
test.describe('pinning on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 } })

  test('shows the missing city under the map, without switching', async ({
    page,
  }) => {
    // Nominatim found the country, but no city.
    await mockGeocoding(page, { country_code: 'no' })
    const fields = form(page)
    const map = page.locator('.location-picker')

    await map.click()

    await expect(
      page.getByRole('status').filter({ hasText: "Couldn't find the city" }),
    ).toBeVisible()
    await expect(fields.city).toBeVisible()
    await expect(fields.country).toBeHidden()
    await expect(fields.latitude).toBeHidden()
    await expect(
      page.getByRole('button', { name: 'Pick on map' }),
    ).toHaveAttribute('aria-pressed', 'true')
    // Under the map, where the user is looking.
    const mapBox = (await map.boundingBox())!
    const cityBox = (await fields.city.boundingBox())!
    expect(cityBox.y).toBeGreaterThan(mapBox.y + mapBox.height)
    // After the map in the page too, so Tab and screen readers reach it
    // after the map, as it is shown.
    const cityAfterMap = await map.evaluate(
      (mapElement) =>
        !!(
          mapElement.compareDocumentPosition(
            document.getElementById('sighting-city')!,
          ) & Node.DOCUMENT_POSITION_FOLLOWING
        ),
    )
    expect(cityAfterMap).toBe(true)

    await fields.city.fill('Byneset')
    await expect(fields.city).toBeVisible()
  })

  test('shows only the message when the pin finds nothing', async ({
    page,
  }) => {
    // At sea, where Nominatim has no place.
    await mockGeocoding(page, {})
    const fields = form(page)

    await page.locator('.location-picker').click()

    await expect(
      page.getByRole('status').filter({ hasText: "Couldn't find the place" }),
    ).toBeVisible()
    await expect(fields.city).toBeHidden()
    await expect(fields.country).toBeHidden()
  })
})

test('scrolling over the map scrolls the page, and Ctrl zooms the map', async ({
  page,
}) => {
  const map = page.locator('.location-picker')
  await map.scrollIntoViewIfNeeded()
  const box = (await map.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  const zoomOut = map.getByRole('button', { name: 'Zoom out' })
  // It starts as far out as the map goes, where zooming out is disabled.
  await expect(zoomOut).toBeDisabled()

  // The wheel alone moves the page past the map and shows how to zoom it.
  const scrolled = await page.evaluate(() => window.scrollY)
  await page.mouse.wheel(0, 240)
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(scrolled)
  await expect(page.getByText(/and scroll to zoom the map/)).toBeVisible()
  await expect(zoomOut).toBeDisabled()

  // The page moved, so the pointer is put back over the map.
  const moved = (await map.boundingBox())!
  await page.mouse.move(moved.x + moved.width / 2, moved.y + moved.height / 2)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -240)
  await expect(zoomOut).toBeEnabled()
  await page.keyboard.up('Control')
})

test('a misspelt place gets a suggestion that finds it', async ({ page }) => {
  // Like Nominatim, which only finds the exact name.
  const queries = await mockPlaceSearch(page, (query) =>
    query === 'trondheim'
      ? [
          {
            place_id: 3,
            display_name: 'Trondheim, Trøndelag, Norway',
            lat: '63.4305',
            lon: '10.3951',
            address: { city: 'Trondheim', country_code: 'no' },
          },
        ]
      : [],
  )
  const search = page.getByRole('combobox', { name: 'Search for a place' })

  await tabTo(page, search)
  await page.keyboard.type('Trondhiem')
  await page.keyboard.press('Enter')

  await expect(
    page
      .getByRole('status')
      .filter({ hasText: 'No places found. Did you mean Trondheim?' }),
  ).toBeVisible()

  // Reached with Tab and chosen with Enter, so it works without a mouse.
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Trondheim' })).toBeFocused()
  await page.keyboard.press('Enter')

  await expect(search).toHaveValue('Trondheim')
  await expect(search).toBeFocused()
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(1)
  expect(queries).toEqual(['trondhiem', 'trondheim'])
})

test('a place can be found and set with the keyboard alone', async ({
  page,
}) => {
  const queries = await mockPlaceSearch(page, [
    {
      place_id: 1,
      display_name: 'Roswell, Chaves County, New Mexico, United States',
      lat: '33.3943',
      lon: '-104.5230',
      address: {
        town: 'Roswell',
        'ISO3166-2-lvl4': 'US-NM',
        country_code: 'us',
      },
    },
    {
      place_id: 2,
      display_name: 'Roswell, Fulton County, Georgia, United States',
      lat: '34.0232',
      lon: '-84.3616',
      address: {
        city: 'Roswell',
        'ISO3166-2-lvl4': 'US-GA',
        country_code: 'us',
      },
    },
  ])
  const fields = form(page)
  const search = page.getByRole('combobox', { name: 'Search for a place' })
  // The shape select has options too, so only look inside the results.
  const results = page.getByRole('listbox').getByRole('option')

  await tabTo(page, search)
  await page.keyboard.type('Roswell')
  await page.keyboard.press('Enter')

  await expect(results).toHaveCount(2)
  await expect(
    page.getByRole('status').filter({ hasText: '2 places found' }),
  ).toBeVisible()
  expect(queries).toEqual(['roswell'])

  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')

  await expect(fields.city).toHaveValue('Roswell')
  await expect(fields.country).toHaveValue('United States')
  await expect(fields.state).toHaveValue('NM')
  await expect(fields.latitude).toHaveValue('33.394300')
  await expect(fields.longitude).toHaveValue('-104.523000')
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await expect(
    page.getByRole('status').filter({ hasText: 'Location set' }),
  ).toBeVisible()
  // The marker is on the map, and Enter did not submit the form.
  await expect(page.getByAltText('Selected location')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

// Without a max, the year took up to six digits, so typing a date in one
// go put the hour into the year (#300).
test('the year in the date takes four digits, then moves to the time', async ({
  page,
}) => {
  await mockGraphql(page)
  await page.goto('./#/submit')
  const field = page.getByLabel('Date and time')
  await field.focus()
  // Day and month in either order, then the year and the time. The "P"
  // picks PM where the time has AM and PM, and is ignored elsewhere.
  await page.keyboard.type('031020260930P', { delay: 20 })
  await expect(field).toHaveValue(/^2026-\d{2}-\d{2}T\d{2}:30$/)
})

test('empty required fields show errors next to each field', async ({
  page,
}) => {
  let createRequests = 0
  page.on('request', (request) => {
    if (request.postDataJSON?.()?.operationName === 'CreateSighting')
      createRequests++
  })
  const fields = form(page)

  await fields.submit.click()

  await expect(page.getByRole('alert')).toHaveText(
    'Please correct the highlighted fields.',
  )
  // aria-describedby ties each message to its field, which is what puts it
  // "next to" the field for screen reader users.
  // The shape also has its help text in the description, after the error.
  const expectedErrors: [Locator, string | RegExp][] = [
    [fields.datetime, 'Enter when you saw the object.'],
    [fields.shape, /^Choose the closest shape\. What the object looked like/],
    [fields.duration, 'Enter how long it lasted, at least 1 second.'],
    [fields.city, 'Enter the city.'],
    [fields.country, 'Enter the country.'],
    [fields.latitude, 'Enter a latitude between -90 and 90.'],
    [fields.longitude, 'Enter a longitude between -180 and 180.'],
    [fields.description, 'Describe what you saw.'],
  ]
  for (const [field, message] of expectedErrors) {
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(field).toHaveAccessibleDescription(message)
  }

  // Fixing a field clears its error, and the others stay.
  await fields.city.fill('Bergen')
  await expect(fields.city).toHaveAttribute('aria-invalid', 'false')
  await expect(fields.city).toHaveAccessibleDescription('')
  await expect(fields.country).toHaveAccessibleDescription('Enter the country.')

  expect(createRequests).toBe(0)
})

test('errors from the server show next to the right field', async ({
  page,
}) => {
  // The server has the final say on every rule, and it answers with BAD_USER_INPUT and a list of field errors.
  await answerOnce(page, 'CreateSighting', {
    json: {
      data: null,
      errors: [
        {
          message: 'The sighting has invalid fields.',
          extensions: {
            code: 'BAD_USER_INPUT',
            fieldErrors: [
              {
                field: 'datetime',
                message: 'datetime is not a valid date and time.',
              },
            ],
          },
        },
      ],
    },
  })
  const fields = form(page)

  await fields.datetime.fill('2003-03-03T12:00')
  await fields.city.fill('Bergen')
  await fields.country.fill('Norway')
  await fields.shape.selectOption('light')
  await fields.duration.fill('30')
  await fields.latitude.fill('60.39')
  await fields.longitude.fill('5.32')
  await fields.description.fill('A light far above the mountains.')
  await fields.submit.click()

  await expect(page.getByRole('alert')).toHaveText(
    'Please correct the highlighted fields.',
  )
  await expect(fields.datetime).toHaveAttribute('aria-invalid', 'true')
  await expect(fields.datetime).toHaveAccessibleDescription(
    'datetime is not a valid date and time.',
  )
  // Only the field the server named is marked.
  await expect(fields.city).toHaveAttribute('aria-invalid', 'false')
  // What the user typed is kept, so they only fix the date.
  await expect(fields.description).toHaveValue(
    'A light far above the mountains.',
  )

  // The next request reaches the normal mock and is accepted.
  await fields.datetime.fill('2024-01-01T12:00')
  await fields.submit.click()
  await expect(page.locator('#sighting-feedback')).toHaveText(
    'Your sighting was added.',
  )
})

test('the error summary links to each invalid field', async ({ page }) => {
  const fields = form(page)
  await fields.submit.click()

  const summaryLinks = page.locator('.submit-sighting__error-summary a')
  await expect(summaryLinks).toHaveCount(8)
  await expect(summaryLinks.first()).toHaveText(
    'Date and time: Enter when you saw the object.',
  )
  // Focus stays on the first invalid field, and Enter on a link moves it to
  // that link's field.
  await expect(fields.datetime).toBeFocused()
  await page.getByRole('link', { name: /^Latitude:/ }).focus()
  await page.keyboard.press('Enter')
  await expect(fields.latitude).toBeFocused()
})

test('a future date is rejected before anything is sent', async ({ page }) => {
  const fields = form(page)
  await fields.datetime.fill('2099-01-01T12:00')
  await fields.city.focus()

  await expect(fields.datetime).toHaveAccessibleDescription(
    'The date and time cannot be in the future.',
  )
})

test('a year before 1900 is rejected when leaving the field', async ({
  page,
}) => {
  const fields = form(page)
  await fields.datetime.fill('1850-01-01T12:00')
  await fields.city.focus()

  await expect(fields.datetime).toHaveAccessibleDescription(
    'The year must be 1900 or later.',
  )
})

test('a new report about an old event comes first under "Recently submitted"', async ({
  page,
}) => {
  const fields = form(page)
  await fields.datetime.fill('1995-06-01T22:00')
  await fields.city.fill('Hamar')
  await fields.country.fill('Norway')
  await fields.shape.selectOption('light')
  await fields.duration.fill('30')
  await fields.latitude.fill('60.79')
  await fields.longitude.fill('11.07')
  await fields.description.fill('A light over Lake Mjøsa.')
  await fields.submit.click()
  await expect(page.locator('#sighting-feedback')).toHaveText(
    'Your sighting was added.',
  )

  // Seen in 1995, so by the date it was seen it is among the oldest.
  await page.goto('./')
  const titles = page.locator('.sighting-list__item h3')
  await expect(titles.first()).not.toHaveText('Hamar, Norway')

  await page
    .getByRole('combobox', { name: 'Sort by' })
    .selectOption({ label: 'Recently submitted' })
  await expect(page).toHaveURL(/[?&]sort=posted-desc/)
  await expect(titles.first()).toHaveText('Hamar, Norway')
})
