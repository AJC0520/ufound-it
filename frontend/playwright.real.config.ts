import { defineConfig, devices } from '@playwright/test'

// Runs e2e-real/ against a real backend and database, with no GraphQL
// mocks, so it catches what the mocked tests in e2e/ can't: a mock that no
// longer answers like the API, or a real query that is too slow.
//
// E2E_BASE_URL points the tests at a site that is already running, like
// the VM after a deploy. Without it, Playwright starts the backend (with
// backend/.env) and the Vite dev server, which proxies GraphQL to it.
const baseURL = process.env.E2E_BASE_URL
const port = 5173
const backendPort = process.env.BACKEND_PORT ?? '3001'

export default defineConfig({
  testDir: './e2e-real',
  forbidOnly: Boolean(process.env.CI),
  // One retry, not two as in the mocked tests. Every attempt of the
  // report test creates a user and a sighting on the real site, even
  // though it deletes them again.
  retries: process.env.CI ? 1 : 0,
  // One test at a time, as one visitor uses the site. The map's first
  // query takes about 2 seconds on the VM, and tests running side by side
  // on the same database pushed it past the time limit below. It also keeps
  // the report test's sighting out of the counts the other tests read.
  workers: 1,
  reporter: process.env.CI
    ? [['github'], ['list'], ['html', { open: 'never' }]]
    : 'list',
  // Five seconds, as for the mocked tests, but here every expectation
  // waits on a real query. A query that keeps a user waiting that long
  // fails the test.
  expect: { timeout: 5_000 },
  use: {
    baseURL: baseURL ?? `http://localhost:${port}/project2/`,
    // The filters show counts as "1,234", the format of the browser's
    // language.
    locale: 'en-US',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: baseURL
    ? undefined
    : [
        {
          command: 'npm run dev:backend',
          cwd: '..',
          env: { PORT: backendPort },
          // Any answer means the server is up. A GET without a query gets
          // 400, which Playwright counts as ready.
          url: `http://localhost:${backendPort}/graphql`,
          reuseExistingServer: !process.env.CI,
        },
        {
          command: `npm run dev -- --port ${port} --strictPort`,
          env: { BACKEND_PORT: backendPort },
          url: `http://localhost:${port}/project2/`,
          reuseExistingServer: !process.env.CI,
        },
      ],
})
