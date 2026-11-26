# AGENTS.md

## Project overview

- **Name:** UFOund it
- **What it is:** UFOund it is a web app for exploring reported UFO sightings.
- **Dataset:** [NUFORC](https://nuforc.org/) UFO sightings, CSV in `backend/data/ufo_sightings_scrubbed.csv` (the Kaggle page is gone), about 80,000 reports, about 15 MB.
- **Current state:** Feature complete. Search, filters, sort and paging run in MySQL behind an Apollo Server GraphQL API, shown as a list or a clustered map. Anonymous users can report, edit and delete sightings and save favorites. The features are described in `README.md` (Functionality) and the API in `docs/api.md`; read those rather than relying on a summary here.
- **Course context:** NTNU IT2810 project. Must be reproducible, accessible and sustainable.

## Tech stack

| Area                 | Choice                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------- |
| Runtime              | Node.js 22 or newer (`engines` in package.json)                                           |
| Frontend             | React, TypeScript, Vite, React Router                                                     |
| API                  | GraphQL (custom backend, Node + TypeScript, Apollo Server)                                |
| GraphQL client       | Apollo Client                                                                             |
| Database             | MySQL, run directly on the VM                                                             |
| Testing              | Vitest + React Testing Library (components), API tests with node --test, Playwright (e2e) |
| Linting / formatting | ESLint, Prettier                                                                          |
| UI libraries         | Leaflet with react-leaflet (OpenStreetMap tiles, no API key), lucide-react icons          |

## Commands

Run from the repository root unless noted.

```bash
# Install dependencies
npm install

# Start frontend dev server (proxies /project2/graphql to the backend)
npm run dev

# Set up the database on the VM (once): install MySQL, create the tables and
# import the dataset. The steps are in docs/database.md#setup-once-on-the-vm,
# changes to an existing database in docs/database.md#database-migrations.

# Start backend dev server (GraphQL on http://localhost:3001, restarts on save)
npm run dev:backend

# If port 3001 is taken, move both to another port. The frontend's
# BACKEND_PORT must match the backend's PORT so Vite proxies GraphQL
# requests to the correct port.
PORT=3002 npm run dev:backend
BACKEND_PORT=3002 npm run dev

# Build (type-check + production build of frontend and backend)
npm run build

# Run the built backend (as on the VM)
npm run start -w backend

# Lint
npm run lint

# Format
npm run format:check

# Run all tests once: frontend (Vitest) and backend (node --test), as CI does.
# No running backend or database is needed; component tests mock Apollo.
npm run test

# The same tests, with how much of the code they run, file by file.
npm run test:coverage

# Run the API tests against the real MySQL database (needs backend/.env).
# They only read, take a few seconds, and skip themselves when no database is
# configured. They also check that "On this day" uses its index.
cd backend && npx tsx --env-file=.env --test src/schema.db.test.ts

# Check that concurrent submissions create one location, also with no state.
# Writes one test location and deletes it again.
cd backend && npx tsx --env-file=.env --test src/db/locations.test.ts

# Re-run frontend tests on every file change while developing
npm run test:watch

# Run end-to-end tests (Playwright). Starts the Vite dev server itself.
# CI runs them too, after the build (see docs/ci-cd.md).
# GraphQL is mocked in the browser with the fixtures in
# frontend/src/tests/mock-sightings.ts, and the map's place lookup
# (Nominatim) is mocked too, so no backend, database or network is needed.
# Install the browser once first: npx -w frontend playwright install chromium
npm run test:e2e

# Run the few e2e tests in frontend/e2e-real/ against the real backend and
# database, with no mocks. Starts the backend and Vite, or reuses them. The
# submit/edit/delete test cleans up after itself, deleting its anonymous user
# straight from the database with the settings in backend/.env, and skips
# itself without them. CI runs them against the live site after each deploy.
npm run test:e2e:real
# Against a running site instead
E2E_BASE_URL=http://your-vm.example.com/project2/ npm run test:e2e:real
```

## Folder structure

```
frontend/
  src/
    App.tsx       Routes; every page except the search page is lazy-loaded
    components/   Reusable UI, one PascalCase file per component with its CSS next to it
    pages/        Route-level components: search, detail, submit, edit and profile
    hooks/        Custom hooks (data fetching, forms, favorites, auth, geocoding, theme, small UI helpers)
    utils/        Pure helpers: formatting, countries, map tiles and icons, Nominatim, form rules
    types/        Shared TypeScript types
    tests/        Vitest tests, and mock-sightings.ts, the fixtures they and the e2e tests share
    graphql/      Apollo Client setup and pagination cache rules (client.ts), the auth header (auth-link.ts), queries.ts and mutations.ts
  e2e/            Playwright tests, axe accessibility checks (accessibility.spec.ts) and the mocks they share (mock-graphql.ts, mock-geocoding.ts)
  e2e-real/       Playwright tests against the real backend and database (playwright.real.config.ts), and the database cleanup they need
backend/          Node + TypeScript GraphQL server (Apollo Server 5)
  src/
    index.ts      Starts the server on PORT (default 3001)
    schema.ts     GraphQL type definitions and resolvers
    validate-sighting.ts  Server-side validation for createSighting and updateSighting, with country-codes.ts
    rate-limit.ts  Limits on submissions and new users per IP address
    db/           MySQL connection pool and the queries: sighting search, clusters, writes and their shared SQL (sighting-*.ts), word matching and spelling suggestions (search-words.ts), on this day, locations, users and favorites
    benchmark-search.ts  Search scalability benchmark, see docs/search-benchmark.md
    *.test.ts     Unit tests next to the code they test. schema-tests/ tests the API against a faked database, schema.db.test.ts against the real one
  db-design/      create-tables.sql, the database schema, and migrations/ for existing databases
  db-installation/  Script that installs MySQL on the VM
  data/           NUFORC CSV, the script that cleans and imports it, its tests, and the offline country lookup (Natural Earth borders)
  dist/           Build output from `npm run build` (git-ignored)
.github/workflows/  CI/CD (checks, then deploy on merge to main)
deploy/           Apache, systemd and sudoers files for the VM
docs/             api.md, database.md, ci-cd.md (CI, deploy, VM setup and rollback), sustainability.md, search-benchmark.md (with its results), ai-usage.md
assets/           README banner and screenshots (WebP, 1024 px wide)
```

## Code style

- TypeScript strict mode. Avoid `any`.
- Follow ESLint and Prettier. Run lint and format before committing.
- Functional React components with hooks.
- Naming: `PascalCase` components, `camelCase` functions and variables, `kebab-case` for non-component files
- Comments should explain why, not what. Write them so external readers can follow the code.

## Accessibility

- Use semantic HTML first. Use ARIA only when semantic elements are not enough.
- All interactive elements must be reachable and usable with the keyboard.
- Visible focus styles. Sufficient color contrast (WCAG AA).
- Images need meaningful `alt` text. Form inputs need labels.

## Sustainability

- Keep the bundle small. Avoid adding dependencies without discussion.
- Optimize and lazy-load images.
- Avoid unnecessary network requests (debounce search, paginate or scroll-load results).
- Sort and filter on the server so the client only loads what it shows.

## Git and workflow

- Work on feature branches. Never push directly to `main`.
- One issue per branch, or several closely related ones (see CONTRIBUTING.md). Small and focused pull requests, linked to every issue they close (`Closes #123`).
- Every pull request needs at least one review from another group member.
- Commit message style: @CONTRIBUTING.md

## Boundaries

Always:

- Run lint and tests before proposing a change is done.
- Ask before making large or cross-cutting changes.

Ask first:

- Adding or upgrading dependencies.
- Changing the database schema or GraphQL schema.
- Changing project structure or tooling.

Never:

- Commit secrets, credentials or `.env` files.
- Use Docker for the database or backend (course requirement).
- Edit generated files or lock files by hand.

## Deployment

- **VM address:** http://your-vm.example.com/project2/
- **Backend port:** 3001
- **GraphQL endpoint:** The frontend calls `/project2/graphql` on its own origin. Apache must proxy it to `http://localhost:3001/graphql`, like the Vite dev proxy does locally. `VITE_GRAPHQL_URL` overrides the URL at build time if needed.
- **How to deploy:** Automatic. The `deploy` job in CI deploys every push to `main` that passes `checks`, and GitHub tracks it as the `production` environment. The frontend goes to `/var/www/html/project2`, the backend runs from `/srv/ufound-it` as the systemd service `ufound-it-backend`. One-time VM setup is in `docs/ci-cd.md`.
- **Backend settings on the VM:** `/srv/ufound-it/backend/.env`, readable with `sudo` (variables in `backend/.env.example`). CI never changes it, and it must never be committed.
- **Bad deploy:** roll back as described in `docs/ci-cd.md`.

## AI usage documentation

The course requires documentation of how AI is used. When AI tools contributed to a change:

- Mention it in the pull request description (tool used, what it helped with, what was changed by hand).- Add notable examples, and mistakes the AI made, to `docs/ai-usage.md`.
- AI output must always be reviewed and understood by the author before it is merged.
