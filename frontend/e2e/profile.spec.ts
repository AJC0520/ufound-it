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
    page.getByRole('link', { name: 'Trondheim, Norway' }),
  ).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})
