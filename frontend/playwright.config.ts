import { defineConfig, devices } from '@playwright/test'

const port = 5173

// The tests mock GraphQL in the browser (see e2e/mock-graphql.ts), so only
// the Vite dev server is needed, not the backend or a database.
export default defineConfig({
  testDir: './e2e',
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  // In CI, failures show up on the pull request ('github'), and the HTML
  // report is uploaded so they can be looked at in detail.
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${port}/project2/`,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npm run dev -- --port ${port} --strictPort`,
    url: `http://localhost:${port}/project2/`,
    // Locally, reuse a dev server that is already running.
    reuseExistingServer: !process.env.CI,
  },
})
