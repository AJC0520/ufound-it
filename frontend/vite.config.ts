import react from '@vitejs/plugin-react'
import { configDefaults, defineConfig } from 'vitest/config'

// Matches the backend's PORT, so `BACKEND_PORT=3002 npm run dev` works
// when the backend runs with `PORT=3002`.
const backendPort = process.env.BACKEND_PORT ?? '3001'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  base: '/project2',
  server: {
    // The frontend always calls /project2/graphql on its own origin. In
    // development Vite forwards it to the backend, on the VM Apache does,
    // so the browser never makes cross-origin (CORS) requests.
    proxy: {
      '/project2/graphql': {
        target: `http://localhost:${backendPort}`,
        rewrite: (path) => path.replace(/^\/project2/, ''),
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/setupTests.ts',
    // e2e/ and e2e-real/ hold Playwright tests, run with `npm run test:e2e`
    // and `npm run test:e2e:real`.
    exclude: [...configDefaults.exclude, 'e2e/**', 'e2e-real/**'],
    // `npm run test:coverage`. Only the app's own code counts, not the
    // tests or the files that only start the app.
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/tests/**',
        'src/setupTests.ts',
        'src/main.tsx',
        'src/vite-env.d.ts',
      ],
      reporter: ['text', 'text-summary'],
    },
  },
})
