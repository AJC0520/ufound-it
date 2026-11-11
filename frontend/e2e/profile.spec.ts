import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { answerOnce, mockGraphql } from './mock-graphql'

async function submitReport(page: Page, city: string, datetime: string) {
  await page.goto('./#/submit')
  await expect(page.getByLabel('Shape')).toBeEnabled()
  await page.getByLabel('Date and time').fill(datetime)
  await page.getByLabel('Shape').selectOption('light')
  await page.getByLabel(/^Duration/).fill('2')
  const manualMode = page.getByRole('button', { name: 'Type it in' })
  if (await manualMode.isVisible()) await manualMode.click()
  await page.getByLabel(/^City/).fill(city)
  await page.getByLabel(/^Country/).fill('Norway')
  await page.getByLabel('Latitude').fill('63.43')
  await page.getByLabel('Longitude').fill('10.39')
  await page.getByLabel('Description').fill(`Profile report from ${city}.`)
  await page.getByRole('button', { name: 'Submit sighting' }).click()
  await expect(
    page.getByRole('heading', { level: 1, name: 'Sighting submitted' }),
  ).toBeVisible()
}

for (const viewport of [
  { label: 'desktop', width: 1280, height: 800 },
  { label: 'mobile', width: 320, height: 740 },
]) {
  test(`submitted reports survive a profile reload and work with the keyboard (${viewport.label})`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    await mockGraphql(page)
    const operations: string[] = []
    const profileHeaders: (string | undefined)[] = []
    page.on('request', (request) => {
      if (!request.url().endsWith('/project2/graphql')) return
      const operation = request.postDataJSON()?.operationName
      operations.push(operation)
      if (operation === 'Profile')
        profileHeaders.push(request.headers().authorization)
    })

    await submitReport(page, 'Trondheim', '2024-03-10T21:15')
    await page.getByRole('button', { name: 'Submit another' }).click()
    await submitReport(page, 'Oslo', '2005-01-01T10:00')
    const key = await page.evaluate(() => localStorage.getItem('auth_key'))
    expect(key).toBeTruthy()

    const profile = page.getByRole('link', { name: 'Profile', exact: true })
    await profile.focus()
    await page.keyboard.press('Enter')
    await expect(profile).toHaveAttribute('aria-current', 'page')
    const main = page.getByRole('main')
    await expect(
      main.getByRole('heading', { level: 1, name: 'Profile' }),
    ).toBeVisible()
    await expect(main.getByRole('listitem')).toHaveCount(2)
    await expect(main.getByRole('heading', { level: 3 })).toHaveText([
      'Oslo, Norway',
      'Trondheim, Norway',
    ])
    await expect(
      main.getByText('This profile belongs to this browser.', { exact: false }),
    ).toBeVisible()

    await page.reload()
    await expect(main.getByRole('listitem')).toHaveCount(2)
    await expect(main.getByRole('heading', { level: 3 })).toHaveText([
      'Oslo, Norway',
      'Trondheim, Norway',
    ])
    expect(await page.evaluate(() => localStorage.getItem('auth_key'))).toBe(
      key,
    )
    expect(profileHeaders).toEqual([`Bearer ${key}`, `Bearer ${key}`])
    expect(
      operations.filter((operation) => operation === 'CreateAnonymousUser'),
    ).toHaveLength(1)

    const { violations } = await new AxeBuilder({ page })
      .withTags([
        'wcag2a',
        'wcag2aa',
        'wcag21a',
        'wcag21aa',
        'wcag22a',
        'wcag22aa',
      ])
      .analyze()
    expect(violations).toEqual([])
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(0)
    await page.screenshot({
      path: `test-results/profile-${viewport.label}.png`,
      fullPage: true,
    })

    await main.getByRole('link', { name: 'Oslo, Norway', exact: true }).focus()
    await page.keyboard.press('Enter')
    await expect(
      main.getByRole('heading', { level: 1, name: 'Oslo, Norway' }),
    ).toBeVisible()
    await expect(main.getByText('Profile report from Oslo.')).toBeVisible()

    await page.evaluate(() => localStorage.removeItem('auth_key'))
    await page.goto('./#/profile')
    await expect(
      main.getByRole('link', { name: 'Report a sighting' }),
    ).toBeVisible()
    expect(
      operations.filter((operation) => operation === 'CreateAnonymousUser'),
    ).toHaveLength(1)
    expect(
      await page.evaluate(() => localStorage.getItem('auth_key')),
    ).toBeNull()
  })
}

test('a profile with more reports than fit on one page loads the rest with the keyboard', async ({
  page,
}) => {
  await mockGraphql(page)
  const afters: unknown[] = []
  page.on('request', (request) => {
    if (!request.url().endsWith('/project2/graphql')) return
    const body = request.postDataJSON()
    if (body?.operationName === 'Profile') afters.push(body.variables.after)
  })
  // The mock pages two at a time, so three reports need a second page.
  await submitReport(page, 'Trondheim', '2024-03-10T21:15')
  for (const city of ['Oslo', 'Bergen']) {
    await page.getByRole('button', { name: 'Submit another' }).click()
    await submitReport(page, city, '2024-03-10T21:15')
  }

  await page.goto('./#/profile')
  const main = page.getByRole('main')
  await expect(main.getByRole('heading', { level: 3 })).toHaveText([
    'Bergen, Norway',
    'Oslo, Norway',
  ])
  await expect(main.getByText('Showing 2 of 3 results')).toBeVisible()

  await main.getByRole('button', { name: 'Load more' }).focus()
  await page.keyboard.press('Enter')
  await expect(main.getByRole('heading', { level: 3 })).toHaveText([
    'Bergen, Norway',
    'Oslo, Norway',
    'Trondheim, Norway',
  ])
  await expect(main.getByText('3 results', { exact: true })).toBeVisible()
  await expect(main.getByRole('button', { name: 'Load more' })).toHaveCount(0)
  // The first page asks without a cursor, the second after its last report.
  expect(afters).toHaveLength(2)
  expect(afters[0] ?? null).toBeNull()
  expect(afters[1]).toBeTruthy()
})

test('a new browser can reach reporting from the empty profile using the keyboard', async ({
  page,
}) => {
  await mockGraphql(page)
  await page.goto('./#/profile')
  const main = page.getByRole('main')
  await expect(
    main.getByText(/You haven't submitted any sightings/),
  ).toBeVisible()
  expect(await page.evaluate(() => localStorage.getItem('auth_key'))).toBeNull()
  await main.getByRole('link', { name: 'Report a sighting' }).focus()
  await page.keyboard.press('Enter')
  await expect(
    main.getByRole('heading', { level: 1, name: 'Report a sighting' }),
  ).toBeVisible()
})

test('a failed profile request can be retried with the keyboard', async ({
  page,
}) => {
  await mockGraphql(page)
  await submitReport(page, 'Trondheim', '2024-03-10T21:15')
  await answerOnce(page, 'Profile', {
    status: 503,
    json: { errors: [{ message: 'Unavailable' }] },
  })
  await page.goto('./#/profile')
  await expect(page.getByRole('alert')).toContainText(
    'Could not load sightings.',
  )
  await page.getByRole('button', { name: 'Try again' }).focus()
  await page.keyboard.press('Enter')
  await expect(
    page.getByRole('link', { name: 'Trondheim, Norway', exact: true }),
  ).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

for (const viewport of [
  { label: 'desktop', width: 1280, height: 900 },
  { label: 'mobile', width: 320, height: 740 },
]) {
  test(`owners edit from profile and detail and see saved changes after reload (${viewport.label})`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    await mockGraphql(page)
    const operations: string[] = []
    page.on('request', (request) => {
      if (request.url().endsWith('/project2/graphql'))
        operations.push(request.postDataJSON()?.operationName)
    })
    await submitReport(page, 'Trondheim', '2024-03-10T21:15')
    await page.getByRole('link', { name: 'Profile', exact: true }).click()
    const main = page.getByRole('main')
    await main
      .getByRole('link', {
        name: 'Edit sighting in Trondheim, Norway',
        exact: true,
      })
      .click()
    await expect(
      main.getByRole('heading', { name: 'Edit sighting' }),
    ).toBeFocused()
    await expect(page.getByLabel(/^City/)).toHaveValue('Trondheim')
    await expect(page.getByLabel('Country')).toHaveValue('Norway')
    await expect(page.getByLabel(/^Duration/)).toHaveValue('120')
    await expect(page.getByLabel('Unit')).toHaveValue('seconds')
    await expect(page.getByLabel('Description')).toHaveValue(
      'Profile report from Trondheim.',
    )
    await page.getByLabel(/^City/).fill('Oslo')
    await page.getByLabel(/^Duration/).fill('90')
    await page.getByLabel('Description').fill('Edited from my profile.')
    const { violations } = await new AxeBuilder({ page })
      .withTags([
        'wcag2a',
        'wcag2aa',
        'wcag21a',
        'wcag21aa',
        'wcag22a',
        'wcag22aa',
      ])
      .analyze()
    expect(violations).toEqual([])
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(0)
    await page.screenshot({
      path: `test-results/edit-sighting-${viewport.label}.png`,
      fullPage: true,
    })
    await page.getByRole('button', { name: 'Save changes' }).focus()
    await page.keyboard.press('Enter')
    await expect(
      main.getByRole('heading', { name: 'Sighting updated' }),
    ).toBeFocused()
    await main.getByRole('link', { name: 'View your sighting' }).click()
    await expect(
      main.getByRole('heading', { level: 1, name: 'Oslo, Norway' }),
    ).toBeVisible()
    await expect(main.getByText('Edited from my profile.')).toBeVisible()
    await expect(main.getByText('1 min 30 sec')).toBeVisible()
    await main.getByRole('link', { name: 'Edit sighting', exact: true }).focus()
    await page.keyboard.press('Enter')
    await expect(page.getByLabel(/^City/)).toHaveValue('oslo')
    await page.getByLabel('Description').fill('Second edit from detail.')
    await page.getByRole('button', { name: 'Save changes' }).click()
    await expect(
      main.getByRole('heading', { name: 'Sighting updated' }),
    ).toBeVisible()
    await main.getByRole('link', { name: 'Back to profile' }).click()
    await expect(main.getByText('Second edit from detail.')).toBeVisible()
    await page.reload()
    await expect(main.getByText('Second edit from detail.')).toBeVisible()
    await main.getByRole('link', { name: 'Back to sightings' }).click()
    await expect(
      main.getByRole('link', { name: /^oslo, Norway$/i }),
    ).toBeVisible()
    await expect(main.getByText('Second edit from detail.')).toBeVisible()
    expect(
      operations.filter((name) => name === 'CreateAnonymousUser'),
    ).toHaveLength(1)
    expect(operations.filter((name) => name === 'UpdateSighting')).toHaveLength(
      2,
    )
  })
}

test('editing without a key is refused without creating another user', async ({
  page,
}) => {
  await mockGraphql(page)
  await page.goto('./#/sightings/3')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Oslo, Norway' }),
  ).toBeVisible()
  await expect(
    page.getByRole('link', { name: 'Edit sighting', exact: true }),
  ).toHaveCount(0)
  await page.goto('./#/sightings/3/edit')
  await expect(page.getByRole('alert')).toHaveText(
    'Only the browser that submitted this sighting can edit it.',
  )
  await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(
    0,
  )
  expect(await page.evaluate(() => localStorage.getItem('auth_key'))).toBeNull()
})

test("another user's or imported report cannot be opened for editing", async ({
  page,
}) => {
  await mockGraphql(page)
  await submitReport(page, 'Trondheim', '2024-03-10T21:15')
  await page.goto('./#/sightings/3/edit')
  await expect(page.getByRole('alert')).toHaveText(
    'Only the browser that submitted this sighting can edit it.',
  )
  await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(
    0,
  )
})

for (const viewport of [
  { label: 'desktop', width: 1280, height: 900 },
  { label: 'mobile', width: 320, height: 740 },
]) {
  test(`profile deletion requires confirmation and survives reload (${viewport.label})`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    await mockGraphql(page)
    let deleteRequests = 0
    page.on('request', (request) => {
      if (
        request.url().endsWith('/project2/graphql') &&
        request.postDataJSON()?.operationName === 'DeleteSighting'
      )
        deleteRequests++
    })
    await submitReport(page, 'Trondheim', '2024-03-10T21:15')
    await page.getByRole('button', { name: 'Submit another' }).click()
    await submitReport(page, 'Oslo', '2005-01-01T10:00')
    await page.getByRole('link', { name: 'Profile', exact: true }).click()
    const main = page.getByRole('main')
    const detailHref = await main
      .getByRole('link', { name: 'Trondheim, Norway', exact: true })
      .getAttribute('href')
    const remove = main.getByRole('button', {
      name: 'Delete sighting in Trondheim, Norway',
    })
    await expect(remove).toBeVisible()
    page.once('dialog', (dialog) => dialog.dismiss())
    await remove.click()
    await expect(main.getByRole('listitem')).toHaveCount(2)
    expect(deleteRequests).toBe(0)
    const { violations } = await new AxeBuilder({ page })
      .withTags([
        'wcag2a',
        'wcag2aa',
        'wcag21a',
        'wcag21aa',
        'wcag22a',
        'wcag22aa',
      ])
      .analyze()
    expect(violations).toEqual([])
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - innerWidth,
      ),
    ).toBeLessThanOrEqual(0)
    await page.screenshot({
      path: `test-results/delete-profile-${viewport.label}.png`,
      fullPage: true,
    })
    page.once('dialog', (dialog) => dialog.accept())
    await remove.focus()
    await page.keyboard.press('Enter')
    await expect(main.getByRole('status')).toHaveText(
      'Your sighting was deleted.',
    )
    await expect(
      main.getByRole('heading', { level: 1, name: 'Profile' }),
    ).toBeFocused()
    await expect(main.getByRole('listitem')).toHaveCount(1)
    await expect(
      main.getByRole('link', { name: 'Oslo, Norway', exact: true }),
    ).toBeVisible()
    expect(deleteRequests).toBe(1)
    await page.reload()
    await expect(main.getByRole('listitem')).toHaveCount(1)
    await expect(
      main.getByRole('link', { name: 'Trondheim, Norway', exact: true }),
    ).toHaveCount(0)
    await page.goto(`./${detailHref}`)
    await expect(
      main.getByRole('heading', { level: 1, name: 'Sighting not found' }),
    ).toBeVisible()
  })

  test(`deleting an open detail page navigates to the profile (${viewport.label})`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport)
    await mockGraphql(page)
    await submitReport(page, 'Trondheim', '2024-03-10T21:15')
    await page.getByRole('link', { name: 'View your sighting' }).click()
    const main = page.getByRole('main')
    await expect(
      main.getByRole('heading', { level: 1, name: 'Trondheim, Norway' }),
    ).toBeVisible()
    page.once('dialog', (dialog) => dialog.accept())
    await main
      .getByRole('button', { name: 'Delete sighting in Trondheim, Norway' })
      .focus()
    await page.keyboard.press('Enter')
    await expect(page).toHaveURL(/#\/profile$/)
    await expect(
      main.getByRole('heading', { level: 1, name: 'Profile' }),
    ).toBeFocused()
    await expect(main.getByRole('status')).toHaveText(
      'Your sighting was deleted.',
    )
    await expect(
      main.getByRole('link', { name: 'Report a sighting' }),
    ).toBeVisible()
    await page.reload()
    await expect(
      main.getByRole('link', { name: 'Report a sighting' }),
    ).toBeVisible()
  })
}

test('a failed deletion keeps the detail page and can be retried', async ({
  page,
}) => {
  await mockGraphql(page)
  await submitReport(page, 'Trondheim', '2024-03-10T21:15')
  await page.getByRole('link', { name: 'View your sighting' }).click()
  await answerOnce(page, 'DeleteSighting', {
    status: 503,
    json: { errors: [{ message: 'Unavailable' }] },
  })
  const remove = page.getByRole('button', {
    name: 'Delete sighting in Trondheim, Norway',
  })
  page.once('dialog', (dialog) => dialog.accept())
  await remove.click()
  await expect(page.getByRole('alert')).toContainText(
    'Could not delete your sighting.',
  )
  await expect(
    page.getByRole('heading', { level: 1, name: 'Trondheim, Norway' }),
  ).toBeVisible()
  page.once('dialog', (dialog) => dialog.accept())
  await remove.click()
  await expect(page).toHaveURL(/#\/profile$/)
  await expect(
    page.getByRole('main').getByRole('link', { name: 'Report a sighting' }),
  ).toBeVisible()
})

test("another user's sighting and requests without a key cannot be deleted", async ({
  page,
}) => {
  await mockGraphql(page)
  await submitReport(page, 'Trondheim', '2024-03-10T21:15')
  const browserKey = await page.evaluate(() => localStorage.getItem('auth_key'))
  for (const key of [browserKey, null]) {
    const response = await page.evaluate(
      async ({ key }) => {
        const result = await fetch('/project2/graphql', {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(key ? { authorization: `Bearer ${key}` } : {}),
          },
          body: JSON.stringify({
            operationName: 'DeleteSighting',
            query:
              'mutation DeleteSighting($id: ID!) { deleteSighting(id: $id) }',
            variables: { id: '3' },
          }),
        })
        return result.json()
      },
      { key },
    )
    expect(response.errors[0].extensions.code).toBe('FORBIDDEN')
  }
  await page.evaluate(() => localStorage.removeItem('auth_key'))
  await page.goto('./#/sightings/3')
  await expect(
    page.getByRole('heading', { level: 1, name: 'Oslo, Norway' }),
  ).toBeVisible()
  await expect(
    page.getByRole('button', { name: /^Delete sighting/ }),
  ).toHaveCount(0)
})

test('a failed edit keeps entered values and can be saved on retry', async ({
  page,
}) => {
  await mockGraphql(page)
  await submitReport(page, 'Trondheim', '2024-03-10T21:15')
  await page.getByRole('link', { name: 'View your sighting' }).click()
  await page.getByRole('link', { name: 'Edit sighting', exact: true }).click()
  await expect(page.getByLabel('Description')).toHaveValue(
    'Profile report from Trondheim.',
  )
  await page.getByLabel('Description').fill('Preserved after a failed save.')
  await answerOnce(page, 'UpdateSighting', {
    status: 503,
    json: { errors: [{ message: 'Offline' }] },
  })
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(page.getByRole('alert')).toContainText(
    'Your sighting could not be saved.',
  )
  await expect(page.getByLabel('Description')).toHaveValue(
    'Preserved after a failed save.',
  )
  await page.getByRole('button', { name: 'Save changes' }).click()
  await expect(
    page.getByRole('heading', { name: 'Sighting updated' }),
  ).toBeVisible()
})
