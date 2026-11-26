# AGENTS.md

## Project overview

- **Name:** UFOund it
- **What it is:** UFOund it, is a webapp that displays UFO sightings.
- **Dataset:** [NUFORC](https://nuforc.org/) UFO sightings, CSV in `backend/data/ufo_sightings_scrubbed.csv` (the Kaggle page is gone), approx 80,000 reports, approx 15mb.
- **Current state:** The backend is an Apollo Server backed by MySQL on the VM. It has the queries `sightings`, `sighting`, `sightingClusters`, `onThisDay`, `shapes`, `countries`, `placeSuggestion`, `me` and `health`, and the mutations `createSighting`, `updateSighting`, `deleteSighting`, `favoriteSighting`, `unfavoriteSighting` and `createAnonymousUser`. The search page fetches sightings through Apollo Client, with search, filters (shape, country, date range, map area), sort and "load more" pagination done in the database, and shows them as a list or as grouped circles on a map. The front page shows "On this day". Users can report sightings through a form with a map and a place search. The UI follows the brand redesign (logo, Bricolage Grotesque wordmark, green accent) and has a light/dark mode switch. Each page shows its own loading and error states. Users are anonymous: the first report or favorite creates a user with a secret key kept in the browser, and the profile page lists their sightings, which they can edit and delete, and their favorites.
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

# Set up the database on the VM (once). Installs MySQL, creates the tables and
# imports the dataset. Full steps are in docs/database.md.
bash backend/db-installation/my-sql-download.sh

# Install the offline country lookup dependency in a Python environment.
python3 -m venv ~/.venvs/ufound-it-data
source ~/.venvs/ufound-it-data/bin/activate
python3 -m pip install -r backend/data/requirements.txt

python3 backend/data/cleanAndInsertDatatoDb.py verify
python3 backend/data/cleanAndInsertDatatoDb.py clean
python3 backend/data/cleanAndInsertDatatoDb.py insert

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

# Run the API tests against the real MySQL database (needs backend/.env).
# They only read, and skip themselves when no database is configured.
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
```

## Folder structure

```
frontend/
  src/
    components/   Reusable UI: header, Footer and front page (Banner, HomeSplash, HomeDiscover), search (SearchBar, SearchFilters, ViewToggle, SightingList, MapThumbnail), map view (SightingClusterMap, ClusterList, ClusterMarker, SightingPreview, MapControls), detail and form (SightingMap, LocationPicker, LocationSection, PlaceSearch, FormField, ErrorSummary), FavoriteButton, DeleteSightingButton, badges, SkipLink and BackLink
    pages/        Route-level components (SearchPage, SightingDetailPage, SubmitSightingPage, EditSightingPage, ProfilePage)
    hooks/        Custom hooks (debounce, sighting search, single sighting, sighting form, favorites, anonymous user, map preview, in view, media query, place search, reverse geocoding, search page memory, document title, theme)
    utils/        Pure helpers (formatting, countries, map tiles and cluster icons, retry, Nominatim place search and reverse geocoding, form helpers)
    types/        Shared TypeScript types
    tests/        Vitest tests and the mock sightings they use as fixtures
    graphql/      Apollo Client setup and pagination cache rules (client.ts), queries.ts and mutations.ts
  e2e/            Playwright tests, axe accessibility checks (accessibility.spec.ts) and the mocks they share (mock-graphql.ts, mock-geocoding.ts)
backend/          Node + TypeScript GraphQL server (Apollo Server 5)
  src/
    index.ts      Starts the server on PORT (default 3001)
    schema.ts     GraphQL type definitions and resolvers
    validate-sighting.ts  Server-side validation for createSighting and updateSighting
    rate-limit.ts  Limits on submissions and new users per IP address
    schema-tests/  API tests against a faked database, one file per feature area, sharing helpers.ts
    schema.db.test.ts  API tests against the real database
    db/           MySQL connection pool, and the queries: sighting search, clusters, writes and the SQL they share (sighting-*.ts), word matching and spelling suggestions for the search (search-words.ts), on this day, locations, users and favorites
  db-design/      create-tables.sql, the database schema, and migrations/ for existing databases
  db-installation/  Script that installs MySQL on the VM
  data/           NUFORC CSV, the script that cleans and imports it, and the offline country lookup (Natural Earth borders)
  dist/           Build output from `npm run build` (git-ignored)
.github/workflows/  CI/CD (checks, then deploy on merge to main)
deploy/           Apache, systemd and sudoers files for the VM
docs/             api.md, database.md, sustainability.md, ai-usage.md, and ci-cd.md (CI, deploy, VM setup and rollback)
assets/           README banner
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
- One issue per branch, small and focused pull requests, linked to the issue (`Closes #123`).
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

- Mention it in the pull request description (tool used, what it helped with, what was changed by hand).
- AI output must always be reviewed and understood by the author before it is merged.
