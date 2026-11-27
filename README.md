![UFOund it](assets/readme_banner.svg)

# T25-Project-2

Group project from the NTNU course IT2810 (Web Development), autumn 2026.

## Contents

1. [Running the Project](#running-the-project)
2. [Working in this repository](#working-in-this-repository)
3. [Project Description](#project-description)
4. [Functionality](#functionality)
5. [GraphQL API Design](#graphql-api-design)
6. [State Management](#state-management)
7. [Database Schema](#database-schema)
8. [Stored User-Generated Data](#stored-user-generated-data)
9. [Accessibility](#accessibility)
10. [Sustainability](#sustainability)
11. [Technology Choices](#technology-choices)
12. [AI Usage](#ai-usage)

More details are in `docs/`:

- [docs/api.md](docs/api.md): the GraphQL API, paging and search
- [docs/database.md](docs/database.md): database setup, data import,
  migrations and schema
- [docs/sustainability.md](docs/sustainability.md): everything we do and
  the measurements
- [docs/ci-cd.md](docs/ci-cd.md): CI, deployment, VM setup and rollback
- [docs/search-benchmark.md](docs/search-benchmark.md): how the search
  scales to ten times the data
- [docs/ai-usage.md](docs/ai-usage.md): how we use AI, with examples
- [CONTRIBUTING.md](CONTRIBUTING.md): branches, commits, pull requests and
  review

## Running the Project

The project has three parts: a MySQL database, a GraphQL backend and a React
frontend. The live version runs at http://your-vm.example.com/project2/.

### Requirements

- [Node.js](https://nodejs.org/) 22 or newer, with npm.
- For the database: MySQL 8 and Python 3.10 or newer on a Linux machine (we use
  the course VM), with Shapely from `backend/data/requirements.txt`.

### 1. Clone and install

```bash
git clone <repo-url>
cd <repo-folder>
npm install
```

### 2. Set up the database (once, on the VM)

Installing MySQL, creating the tables and importing the dataset is described
in [docs/database.md](docs/database.md#setup-once-on-the-vm). To run locally
without your own MySQL, use the VM's database through an SSH tunnel (see
below).

### 3. Start the backend

The backend needs a MySQL database. Locally, the easiest is the VM's
database through an SSH tunnel. Keep this terminal open (needs the NTNU
network or VPN):

```bash
ssh -L 3306:localhost:3306 <your-username>@your-vm.example.com
```

The backend reads its database settings from `backend/.env`, which is not
committed. Copy `backend/.env.example` to `backend/.env`. The defaults work
with the tunnel, so only `DB_PASSWORD` is missing. On the VM, it is in the
deployed backend's settings:

```bash
sudo grep DB_PASSWORD /srv/ufound-it/backend/.env
```

Then, in a new terminal:

```bash
npm run dev:backend
```

GraphQL is now served on http://localhost:3001/graphql. To run the built
version, as on the VM, use `npm run build` and then `npm run start -w backend`.

### 4. Start the frontend

In a second terminal, from the repository root:

```bash
npm run dev
```

Open the address Vite prints, usually http://localhost:5173/project2/. Vite
forwards `/project2/graphql` to the backend, so no CORS setup is needed.
Pages show their own error states if requests fail. If port 3001 is taken,
run `PORT=3002 npm run dev:backend` and `BACKEND_PORT=3002 npm run dev`
so Vite forwards requests to the correct backend port.

### Other commands

| Command                 | What it does                                                  |
| ----------------------- | ------------------------------------------------------------- |
| `npm run build`         | Type-checks and builds the frontend and the backend.          |
| `npm run lint`          | ESLint for the frontend and the backend.                      |
| `npm run format:check`  | Prettier check for the whole repository.                      |
| `npm run test`          | Frontend and backend tests. No backend or database needed.    |
| `npm run test:e2e`      | Playwright tests in a real browser, with GraphQL mocked.      |
| `npm run test:e2e:real` | A few Playwright tests against the real backend and database. |
| `npm run test:coverage` | The tests, with how much of the code they run (below).        |

The API tests that run against the real database are described in
[AGENTS.md](AGENTS.md#commands).

### End-to-end tests

The end-to-end tests in `frontend/e2e/` use Playwright to click through the
app in Chromium: search, filters, sorting, the map view, the detail page, the
submit and edit forms, the profile, favorites and the accessibility checks. GraphQL and the map's place lookup are mocked in
the browser, so they need no backend, database or network.

```bash
# Once: download the browser Playwright uses
npx -w frontend playwright install chromium

# Run all of them. Starts the Vite dev server on port 5173 by itself,
# or reuses one that is already running.
npm run test:e2e

# Run one file, or watch the tests in a visible browser
npm run test:e2e -- e2e/search-flow.spec.ts
npm run test:e2e -- --headed
```

CI runs them on every pull request and every push to `main`. When they fail there, the HTML report with
screenshots and traces is attached to the run as `playwright-report`.

#### Against the real backend

Mocks can drift from the real API, and they answer at once however slow the
real query is. So a few tests in `frontend/e2e-real/` use the real backend and
database instead: search, a filter, sorting, load more, the detail page, a
spelling suggestion and the map, and one test that submits a sighting, edits it
and deletes it again. Any expectation that waits more than 5 seconds for the
backend fails.

```bash
# Starts the backend (with backend/.env) and the Vite dev server, or reuses
# them if they are running.
npm run test:e2e:real

# Against a site that is already running, such as the VM
E2E_BASE_URL=http://your-vm.example.com/project2/ npm run test:e2e:real
```

The submit test leaves nothing behind. It uses places that are in the dataset
already, deletes the sighting through the app, and deletes the anonymous user
it created straight from the database, since no API can. For that it reads the
database settings from `backend/.env`, or from the file `E2E_DB_ENV_FILE`
names, and skips itself without them. The other tests only read. CI runs them
all against the live site after every deploy
(see [docs/ci-cd.md](docs/ci-cd.md#end-to-end-tests-against-the-live-site)).

### Test coverage

`npm run test:coverage` runs the frontend and backend tests and prints how
much of the code they run, file by file. The frontend uses Vitest's v8
coverage, the backend Node's built-in coverage. Only the app's own code
counts, not the tests.

| Part     | Lines | Branches | Functions |
| -------- | ----: | -------: | --------: |
| Frontend |  73 % |     75 % |      70 % |
| Backend  |  96 % |     97 % |      96 % |

Measured on 26 November 2026. The least covered files are mostly tested in
other ways that these numbers leave out:

- **Frontend:** `App.tsx`, `ClusterList.tsx` and the start page animation
  (`SplashScene.tsx`, `splash-track.ts`) at 0 %, `MapControls.tsx` at 40 %
  and `HomeSplash.tsx` at 64 %. They need a real browser with a map or an
  animation, so the end-to-end tests cover them, which are not counted.
- **Backend:** `on-this-day.ts` at 42 % and `locations.ts` at 73 %. Their
  SQL is tested against the real database (`schema.db.test.ts` and
  `locations.test.ts`), which is skipped without one, so it is not counted.

The tests for the Python import script are described in
[docs/database.md](docs/database.md#testing-the-import).

### Starting the backend on the VM

On the VM, every merge to `main` is deployed automatically, and the backend
runs as the systemd service `ufound-it-backend` from `/srv/ufound-it`, with
its settings in `/srv/ufound-it/backend/.env`. Apache serves the frontend and
forwards `/project2/graphql` to the backend. How the VM is set up, how to
check the service, and how to roll back a bad deploy is in
[docs/ci-cd.md](docs/ci-cd.md).

## Working in this repository

`main` is protected, so all work happens on a branch named after its issue,
for example `155-add-multi-select-filters-with-result-counts`, and is merged
through a pull request. A pull request needs a passing CI run and an
approval from another group member. Branch naming, the commit format and
the review rules are in [CONTRIBUTING.md](CONTRIBUTING.md).

## Project Description

UFOund it is a web application for exploring reported UFO sightings. You can
see where people have observed UFOs, what the objects looked like and what the
observers wrote about them.

The data is a dataset of about 80,000 reports collected by the National UFO
Reporting Center ([NUFORC](https://nuforc.org/)). We got it from Kaggle, but
the dataset page has been removed, so the CSV file we use is kept in this
repository as `backend/data/ufo_sightings_scrubbed.csv`. Each report has a date and time, city, state, country, the
shape of the object, how long the sighting lasted, a free text comment from the
observer, the date it was posted and the latitude and longitude of the
location.

We chose this topic because it is fun and a little unusual, and because the
dataset suits the requirements of the project well. The coordinates let us show
every sighting on a map, the comments give us real text to search in, and the
shapes and dates are natural things to sort and filter on. With 80,000 rows the
dataset is also large enough that searching, sorting and paging have to happen
on the server, which is what the course asks for.

The sightings are stored in a MySQL database on the course VM and served
through a GraphQL API. Search, sorting and paging happen in the database, so
the browser only loads what it shows.

## Functionality

**Search.** A search field finds sightings by place, shape or words in the
comment. Every word must match something, but each word on its own: in
"fireball phoenix", "fireball" can be the shape and "phoenix" the city. Place
and shape words match from the start of a word ("tri" finds triangle, "york"
finds New York), country names work as well as codes ("norway" finds `no`),
and so do everyday names and codes for the largest countries ("usa", "uk" and
"england"), and comments match whole words ("ball" does not find "fireball"). Filler
words like "the" are ignored. The search is case insensitive and waits until
the user stops typing, so it does not send a request for every keystroke.
When nothing matches, it suggests a spelling ("Did you mean trondheim?")
instead of changing the search by itself. How it uses the indexes is in
[docs/api.md](docs/api.md#search-uses-the-indexes).

**Front page.** A short welcome, and "On this day": how many sightings were
reported on today's date in other years, with the oldest three. Phones show
them as short cards, with the year and place only.

**List view.** Search results are shown as a list where each sighting has a
small map picture, the location, date, shape, duration and comment. The pin
on the map picture has a small drawing of the reported shape. Phones leave
the pictures out. The list loads 10 sightings at a time, and a "Load
more" button fetches the next page. Long comments are cut at three lines; the
full text is on the detail page. Clicking anywhere on a sighting opens its
detail page.

![The list view searching for "triangle": 8,612 results, each with a small map picture whose pin shows a triangle, the place, dates, shape, duration and comment. The first is a user-submitted sighting from Oslo.](assets/screenshot-list.webp)

**Map view.** A Map button shows the same search and filters on a world map.
Sightings that are close together are grouped into one circle with a count,
and pressing a group zooms in on it. A group whose sightings are all at the
same spot opens them as a list instead, and a single sighting shows a
preview card. A list of the largest groups in view under the map does the
same for keyboard and screen reader users.

![The map view of the whole world, with green circles showing how many sightings are in each area, from 36k in the eastern United States to single sightings in the oceans. 79,999 sightings in this area.](assets/screenshot-map.webp)

**Detail view.** Each sighting has its own page with a larger map that can be
dragged and zoomed, along with all the information about the report. The page
has its own URL, so a sighting can be shared or bookmarked.

![The detail page of a sighting in Phoenix, Arizona on 27 November 2013: the witness report "Amber-Orange triangle of 3 lights southeast of Phoenix, AZ.", shape, duration, report date and coordinates, next to a street map with a pin on Phoenix.](assets/screenshot-detail.webp)

**Sorting.** Results can be sorted by newest or oldest first, by when the
report was submitted ("Recently submitted"), or alphabetically by city or
shape. "Recently submitted" puts a new report about an old event at the top,
so it is easy to find again. The sorting runs in the database, so it covers
all results and not only the ones loaded. The search and sort choices are kept
in the URL, so they are still there when the user returns from a detail page
or refreshes.

**Adding sightings.** Users can report their own sightings with a form. The
location is picked on a map, found by searching for a place name, or typed in
as coordinates. If a place search finds nothing, the form suggests a
corrected spelling ("Did you mean Trondheim, Norway?"). The server validates the input, and the sighting is stored in
the database and shown alongside the ones from the dataset, with a "User
submitted" label in the list and on its detail page.

![The "Report a sighting" form, with fields for the date and time, shape and duration, and a section for where it happened with a place search.](assets/screenshot-submit.webp)

**Your sightings and favorites.** The profile page lists the sightings you
have reported from this browser, and the ones you have saved with the
Favorite button. You can edit or delete your own sightings from their detail
page. There is no sign-up; see
[Stored User-Generated Data](#stored-user-generated-data).

**Filtering.** Results can be filtered by one or more shapes, one or more
countries and a date range, together with the search. The shape and country
lists come from the API, and each option shows how many results it would
give. Selected options come first, and options that would give no results
are listed last, under a divider. Opening a group on the map that cannot be split further filters the
list to that map area. Each active filter is shown as a chip that removes
it, with a button that clears them all. Like the search and sort, the
filters are kept in the URL and run in the database.

## GraphQL API Design

The schema is in `backend/src/schema.ts`.

- `sighting(id)` returns one sighting, or null if it does not exist.
- `sightings(search, filter, sort, first, after)` returns a page of sightings
  with `totalCount`, `totalCountCapped`, `pageInfo`, counts for the filter
  options and a spelling `suggestion`. Search, filters and sort all run in
  the database.
- `sightingClusters(search, filter, zoom, bounds)` groups the same matches
  for the map.
- `onThisDay(month, day)` returns the count and the oldest three sightings
  on a date in any year.
- `createSighting(input)` stores a user-submitted sighting. The server
  validates it and returns an error for each invalid field.
  `updateSighting(id, input)` and `deleteSighting(id)` change or remove one,
  only for the user who reported it.
- `createAnonymousUser` makes a user and returns its secret key, and `me`
  returns the current user with their sightings and favorites.
  `favoriteSighting(id)` and `unfavoriteSighting(id)` save and remove a
  favorite.
- `shapes` and `countries` return the options for the filters, and
  `placeSuggestion(search)` corrects a misspelled place for the report
  form's place search.
- `health` returns "ok" when the server is up (used by the deploy check).

Pages use keyset cursors behind a "Load more" button, so for the date sorts
every page is as fast as the first, and the count stops at 10,000 so it stays
fast for broad searches. Why, and how search uses the indexes, with measurements, is in
[docs/api.md](docs/api.md).

## State Management

Each kind of state is kept where it fits best, so there is no global store:

| State                                                     | Where            | Why                                                                       |
| --------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------- |
| Results, pages, the user's sightings and favorites        | Apollo cache     | It is data from the server, and Apollo already keeps and updates it       |
| Search, filters, sort, list or map, map position and area | URL              | A search can be shared, bookmarked, reloaded and reached with Back        |
| Form fields, open menus and dialogs                       | Component state  | Only one component needs it, and it can be forgotten when the page closes |
| The user's key and the theme                              | `localStorage`   | They belong to this browser and must survive closing it                   |
| Where the search page was scrolled to                     | `sessionStorage` | So Back from a sighting returns to the same place, for this tab only      |

**Apollo cache.** [frontend/src/graphql/client.ts](frontend/src/graphql/client.ts)
has type policies that keep one list per search, filter and sort, so every
"Load more" page is added to the same list, and going back to a search
needs no new request. A favorite is shown as saved at once, before the
server answers, and is put back if the server refuses
([frontend/src/hooks/use-favorite.ts](frontend/src/hooks/use-favorite.ts)).
Adding, editing or deleting a sighting updates or drops the cached lists
it is in, so the search, map and profile show the change.

**URL.** [frontend/src/hooks/use-sighting-search.ts](frontend/src/hooks/use-sighting-search.ts)
reads the search and filters from the URL and writes them back, so the
URL is the only copy and the page and the address bar cannot disagree.

**Why no Redux or similar.** Almost all shared state is server data,
which Apollo already caches, and the rest is in the URL. A store like
Redux or Zustand would hold a second copy of the same data that would
have to be kept in step, and add a dependency to the bundle, which the
sustainability goals say to avoid without a reason.

## Database Schema

Sightings, locations and shapes are separate tables, with indexes for the
sorts, filters, map and word search. A users table links sightings to the
anonymous user who reported them, and a favorites table holds each user's
saved sightings. The diagram and the reasons are in
[docs/database.md](docs/database.md#schema).

## Stored User-Generated Data

The main data users create are their own sighting reports. A report has
the same fields as the sightings in the dataset, which means location, date and
time, shape, duration and a comment. These are stored permanently in the
database.

Reports are marked as user submitted, to tell them apart from the dataset,
and the interface shows this as a "User submitted" label. The label is text
rather than only a color or icon, so it is read by screen readers too.

### Anonymous users

There is no sign-up or password
([#128](https://github.com/AJC0520/ufound-it/issues/128)). The first
time someone reports a sighting, the server creates an anonymous user and
gives the browser a random secret key, which it keeps in `localStorage`
([#129](https://github.com/AJC0520/ufound-it/issues/129)). The
browser sends the key with every request, and the database only stores a
hash of it.

- **Own sightings.** New sightings are linked to the user who reported them
  ([#130](https://github.com/AJC0520/ufound-it/issues/130)). The
  profile page lists them
  ([#131](https://github.com/AJC0520/ufound-it/issues/131)), and
  users can edit
  ([#132](https://github.com/AJC0520/ufound-it/issues/132)) and
  delete ([#133](https://github.com/AJC0520/ufound-it/issues/133))
  their own sightings.
- **Tied to the browser.** Clearing the browser's data or using another
  browser means starting as a new user, without access to earlier reports.

### Favorites

A Favorite button in the list and on the detail page saves a sighting
([#136](https://github.com/AJC0520/ufound-it/issues/136)). If the
browser has no user yet, the first favorite creates one, like the first
report does. Favorites are stored in the database, one row for each user and
sighting ([#135](https://github.com/AJC0520/ufound-it/issues/135)),
and listed on the profile, the most recently saved first
([#134](https://github.com/AJC0520/ufound-it/issues/134)).

## Accessibility

We aim for [WCAG 2.2](https://www.w3.org/TR/WCAG22/) level AA.

- **Structure.** Pages use semantic HTML: one `h1` per page, real links and
  buttons, a labelled search form, and a `<label>` for every form field.
- **Keyboard.** Everything can be used with the keyboard, and every control has a
  visible focus ring. Each search result is two Tab stops: its link and its
  Favorite button. The map pictures in the list are hidden from the keyboard
  and screen readers, since the link next to them already names the place.
  The circles on the map view are not Tab stops; the list of the largest
  groups under the map does the same with buttons. The map on the detail
  page can be focused, moved with the arrow keys and zoomed with + and -. The
  zoom buttons keep focus when pressed, so they can be pressed again. On the submit and edit
  pages, a crosshair shows the middle of the focused map, and Enter or Space
  places the pin there. Shapes and countries that find nothing with the other
  filters show "(0)" but can still be ticked, on purpose: a disabled checkbox
  is skipped when tabbing and by some screen readers, ticking one does no
  harm, and it can find results once the other filters change.
- **Focus.** When content that has focus is replaced, focus moves to what
  replaced it: the first new result after "Load more", the first invalid field
  after a failed submit, and the heading when the form changes to its
  confirmation.
- **Screen readers.** A live region reads the result count after a search
  and the progress after "Load more". Errors use `role="alert"`, and form errors
  are linked to their fields with `aria-describedby`.
- **Contrast.** Text and focus rings meet AA contrast in both light and dark
  mode.

**How we check it.** `npm run test:e2e` includes
`frontend/e2e/accessibility.spec.ts`, which runs
[axe](https://github.com/dequelabs/axe-core) with its WCAG 2.0–2.2 A and AA
rules on the search page (as a list, as a map, and with a preview open), a
detail page, the submit form (also with its errors showing), the edit page and
the profile (also with a favorite). Each runs at 1280 px and 375 px wide, in
light and dark mode, and the test fails on any violation. It also checks that each page fits
320 px without scrolling sideways. Other e2e tests fill in and submit the form
using only the keyboard. Automated checks don't catch everything: axe can't
work out the contrast of text that overlaps the maps and leaves it for manual
review.

## Sustainability

The app only downloads and computes what the user sees:

- **Less data over the network.** Search, filters, sort and paging run on the
  server, 10 sightings at a time. Search waits until the user stops typing.
  HTML, CSS, JavaScript and GraphQL responses are gzipped, and Apollo Client
  and the browser cache what has been loaded.
- **Less to download.** The detail, submit, profile and edit pages, the map
  view and Leaflet load only when needed. The results show small map pictures
  instead of maps, loaded only when they scroll into view (21 tiles instead
  of 72 for 20 results, in a test on a local build).
- **Less work on the server.** Cursor paging, a capped count and a `FULLTEXT`
  index keep each search short, e.g. "hovering" went from 358 ms to 60 ms.
- **Kind to free services.** At most one geocoding request per pin to
  Nominatim, and CI caches and reuses what it has already done.
- **Dark mode**, which uses less power on OLED screens.

Measured on the deployed site on 26 November 2026, the first visit to the
search page on desktop is 16 requests and 247 kB. Lighthouse Performance is
100 on desktop and 95 on mobile. Everything we do, all measurements and the known gaps are in
[docs/sustainability.md](docs/sustainability.md).

## Technology Choices

The frontend is React and TypeScript, built with Vite. The backend is a
Node.js GraphQL server in TypeScript, with MySQL, run directly on the
course VM. The main choices:

| Choice                                                                    | Instead of                        | Why                                                                                        | Cost                                                                  |
| ------------------------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| MySQL ([more](docs/database.md))                                          | A document database like MongoDB  | The data is relational, and search, filters and sorting need joins, indexes and `FULLTEXT` | —                                                                     |
| Apollo Client and Server ([more](#state-management))                      | Plain `fetch`                     | The cache merges pages and updates lists after a change, so we need no store of our own    | About 32 kB gzipped on every page                                     |
| Leaflet and OpenStreetMap ([more](docs/sustainability.md))                | Google Maps or Mapbox             | Free, no API key, and Leaflet only loads on pages with a map                               | Volunteer tile servers, so the list shows map pictures, not live maps |
| Typo fixes on our server ([more](docs/sustainability.md))                 | Photon                            | No extra outside service without an uptime guarantee                                       | Only places with sightings can be suggested                           |
| HashRouter                                                                | URLs without `#`                  | The site is static files on Apache, so normal URLs would 404 on reload                     | A `#` in the URL                                                      |
| "Load more" ([more](docs/api.md#pagination-keyset-cursors-and-load-more)) | Page numbers or endless scrolling | Every page is as fast as the first, and the footer and keyboard use are not lost           | Cannot jump to a page                                                 |
| Anonymous users ([more](#stored-user-generated-data))                     | Logins                            | No names, emails or passwords to protect, and no sign-up                                   | A profile belongs to one browser                                      |
| Map grouped on the server ([more](docs/api.md#operations))                | Grouping in the browser           | Sends at most 1,000 groups instead of 80,000 positions                                     | A request for each zoom and move                                      |

### Libraries

| Library                           | What it does                                                            |
| --------------------------------- | ----------------------------------------------------------------------- |
| React, React DOM                  | The user interface                                                      |
| React Router                      | Pages and the URL (search, detail, submit, edit, profile)               |
| Apollo Client, graphql, RxJS      | GraphQL requests and the cache. Apollo Client needs RxJS                |
| Leaflet, react-leaflet            | The interactive maps, as React components                               |
| lucide-react                      | Icons. Only the icons used are bundled                                  |
| Apollo Server, graphql            | The GraphQL server                                                      |
| mysql2                            | The backend's MySQL connection pool and queries                         |
| Shapely (Python)                  | Finds countries from coordinates when importing the dataset             |
| Vite, TypeScript, tsx             | Builds the frontend, checks types, runs the backend in development      |
| Vitest, Testing Library, jsdom    | Component and hook tests, without a browser                             |
| `@vitest/coverage-v8`             | How much of the frontend code the tests run                             |
| Node's test runner                | Backend API tests, against a faked and against the real database        |
| Playwright                        | End-to-end tests in a real browser, mocked and against the real backend |
| axe-core (`@axe-core/playwright`) | Checks every page against WCAG 2.2 AA in the end-to-end tests           |
| ESLint, Prettier                  | Linting and formatting, also in CI                                      |

Every pull request is checked by CI and reviewed by another group member
before it is merged into main.

## AI Usage

We use AI coding assistants, mainly Claude Code, as a help and not as the
author. Everything it produces is read, understood and reviewed by a group
member before it is merged, and decisions about architecture and scope are
made by the group. When AI has contributed to a change, the pull request
description says which tool was used and what it helped with.

How we use it, with concrete examples linked to the commits, is in
[docs/ai-usage.md](docs/ai-usage.md).
