import { defineConfig, devices } from '@playwright/test'

const port = 5173

// The tests mock GraphQL in the browser (see e2e/mock-graphql.ts), so only
// the Vite dev server is needed, not the backend or a database.
export default defineConfig({
  testDir: './e2e',
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${port}/project2/`,
    trace: 'on-first-retry',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npm run dev -- --port ${port} --strictPort`,
    url: `http://localhost:${port}/project2/`,
    // Locally, reuse a dev server that is already running.
    reuseExistingServer: !process.env.CI,
  },
})
