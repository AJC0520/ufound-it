# T25-Project-2

Group project from the NTNU course IT2810 (Web Development), autumn 2026.

## Contents

1. [Running the Project](#running-the-project)
2. [Working in this repository](#working-in-this-repository)
3. [Project Description](#project-description)
4. [Functionality](#functionality)
5. [GraphQL API Design](#graphql-api-design)
6. [Stored User-Generated Data](#stored-user-generated-data)
7. [Accessibility](#accessibility)
8. [Sustainability](#sustainability)
9. [Technology Choices](#technology-choices)
10. [AI Usage](#ai-usage)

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

The scripts need `sudo` and the `mysql` client. Run them from the repository
root:

```bash
# Installs MySQL, creates the database project_2_db and the user project_2_app
# with a random password, and creates the tables. The password is saved in
# ~/.config/project_2/mysql.cnf.
bash backend/db-installation/my-sql-download.sh

# Install the offline country lookup dependency in a Python environment.
python3 -m venv ~/.venvs/ufound-it-data
source ~/.venvs/ufound-it-data/bin/activate
python3 -m pip install -r backend/data/requirements.txt

# Checks and cleans the NUFORC CSV (about 80,000 rows), then imports it.
python3 backend/data/cleanAndInsertDatatoDb.py verify
python3 backend/data/cleanAndInsertDatatoDb.py clean
python3 backend/data/cleanAndInsertDatatoDb.py insert
```

`insert` reads the password from `~/.config/project_2/mysql.cnf`. Use
`--mysql-config` to point it at another file.

#### Country enrichment

Missing countries are looked up from latitude/longitude using the bundled
[Natural Earth 1:10m Admin 0 country borders](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/).
The import stores lowercase two-letter codes such as `nz`, matching the original
`us`, `ca`, `gb`, `au` and `de` codes, which are preserved. Matching country notes
are removed from city names: `gisborne (new zealand)` becomes `gisborne`, while
local notes such as `(nsw)` remain. Both `clean` and `insert` apply this step,
so previously cleaned CSVs also receive country codes on import.

Lookup runs locally, without AI guesses, network requests or a geocoding API.
Points outside the polygons receive a **nearest-border estimate**, reported as
a country warning in the issues CSV (or on stderr when importing an older clean
file). This uses longitude/latitude distance, including wraparound at the
dateline, not territorial waters or geodesic distance. Such estimates and
incorrect source coordinates need human review; country codes are not proof of
jurisdiction. Natural Earth's disputed areas without two-letter codes use this
fallback too. Its `ISO_A2_EH` field supplies codes including `fr` and `no` where
the primary ISO field is unset, and the conventional `xk` code for Kosovo.
Without coordinates a missing country stays blank.

The bundled `backend/data/ne_10m_admin_0_countries.geojson` is the unmodified
[Natural Earth v5.1.2 release file](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_countries.geojson).
Natural Earth data is [public domain](https://www.naturalearthdata.com/about/terms-of-use/).
SHA-256: `239eec57ac17f100a11e2536cffc56752c318b50ae765b0918ff7aab4ce8f255`.
The borders are used only by the Python data tools, not shipped in the frontend.

For an existing database, run the data-only country backfill described in
[Database migrations](docs/ci-cd.md#database-migrations). Do not reimport the
dataset: the migration preserves sighting IDs, submissions and favorites.

### 3. Start the backend

The backend reads its database settings from `backend/.env`, which is not
committed. Copy `backend/.env.example` to `backend/.env` and set `DB_PASSWORD`
to the password from `~/.config/project_2/mysql.cnf`. Then:

```bash
npm run dev:backend
```

GraphQL is now served on http://localhost:3001/graphql. To run the built
version, as on the VM, use `npm run build` and then `npm run start -w backend`.

**Running locally against the VM's database.** Instead of installing MySQL,
open an SSH tunnel and keep the terminal open (needs the NTNU network or VPN):

```bash
ssh -L 3306:localhost:3306 <user>@your-vm.example.com
```

Then use `DB_HOST=localhost` in `backend/.env` as usual.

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

| Command                | What it does                                               |
| ---------------------- | ---------------------------------------------------------- |
| `npm run build`        | Type-checks and builds the frontend and the backend.       |
| `npm run lint`         | ESLint for the frontend and the backend.                   |
| `npm run format:check` | Prettier check for the whole repository.                   |
| `npm run test`         | Frontend and backend tests. No backend or database needed. |
| `npm run test:e2e`     | Playwright tests in a real browser, with GraphQL mocked.   |

The API tests that run against the real database are described in
[AGENTS.md](AGENTS.md#commands). Before the first `npm run test:e2e`, install
the browser it uses with `npx -w frontend playwright install chromium`.

Run the Python import and country-migration tests separately, with the Python
environment above active:

```bash
python3 -m unittest discover -s backend/data -p 'test_*.py'
```

They cover country polygons, offshore estimates, country-note cleanup, safe
migration planning, and every accepted row of the real CSV. The current source
produces 80,328 accepted sightings, 165 country codes and 322 estimated country
assignments. Four malformed rows are rejected by the existing import validation;
inspect the rejected-row report rather than silently importing them.

### Starting the backend on the VM

Everything needed to start the backend is in this repository and on the VM:

- The backend runs as the systemd service `ufound-it-backend` from
  `/srv/ufound-it`, on port 3001. Apache forwards
  `/project2/graphql` to it. Check it with
  `sudo systemctl status ufound-it-backend` and
  `journalctl -u ufound-it-backend -n 50`.
- The database settings are in `/srv/ufound-it/backend/.env` (readable with
  `sudo`). The variables are listed in `backend/.env.example`. The database
  password is also in `~/.config/project_2/mysql.cnf` for the account that ran
  the install script.
- To start the backend by hand instead:
  `cd /srv/ufound-it/backend && /srv/ufound-it/node --env-file=.env dist/index.js`.
- How the VM is set up, and how every merge to `main` is deployed, is in
  [docs/ci-cd.md](docs/ci-cd.md).

## Working in this repository

`main` is protected — you cannot push to it directly. Work on a branch and
open a pull request:

```bash
git checkout -b my-feature
git push -u origin my-feature
```

Before a pull request can be merged:

1. **A group member must approve it.** You cannot approve your own pull
   request, and approvals from staff do not count — you review each other's
   code.
2. **Every review comment must be marked resolved.** Reply to each one, fix it
   or explain why not, then click _Resolve conversation_.
3. **Pushing new commits dismisses the approval**, so if you change something
   after being approved, ask for another review. This is deliberate: what was
   approved is what gets merged.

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

**Search.** A search field finds sightings by city, shape or words in the
comment. The search is case insensitive and waits until the user stops typing
before it runs, so it does not send a request for every keystroke. City and
shape match from the start ("tri" finds triangle), while comments match whole
words, and every word must be there ("bright light"). Comments use a MySQL
`FULLTEXT` index, so a search does not read every row, and "ball" does not
match "fireball". MySQL leaves out very short words and common ones like "the"
from that index, so those only match city and shape.

**List view.** Search results are shown as a list where each sighting has a
small map, the location, date, shape, duration and comment. The list loads 20
sightings at a time, and a "Load more" button fetches the next page. Clicking
anywhere on a sighting opens its detail page.

**Detail view.** Each sighting has its own page with a larger map that can be
dragged and zoomed, along with all the information about the report. The page
has its own URL, so a sighting can be shared or bookmarked.

**Sorting.** Results can be sorted by newest or oldest first, or
alphabetically by city or shape. The sorting runs in the database, so it covers
all results and not only the ones loaded. The search and sort choices are kept
in the URL, so they are still there when the user returns from a detail page
or refreshes.

**Adding sightings.** Users can report their own sightings with a form that
includes a map to pick the location. The server validates the input, and the
sighting is stored in the database and shown alongside the ones from the
dataset, with a "User submitted" label in the list and on its detail page.

**Filtering.** Results can be filtered by shape, country and a date range,
together with the search. The shape and country lists come from the API, and
the active filters are listed with a button that clears them all. Like the
search and sort, the filters are kept in the URL and run in the database.

**Not done yet.** The end-to-end tests run locally with `npm run test:e2e`,
but not yet in CI.

## GraphQL API Design

The schema is in `backend/src/schema.ts`.

- `sighting(id)` returns one sighting, or null if it does not exist.
- `sightings(search, filter, sort, first, after)` returns a page of sightings
  with `totalCount`, `totalCountCapped` and `pageInfo`. Search matches city,
  shape and comments.
  Filters are shape, country, state and a date range. Sort is date (newest or
  oldest), city or shape. All of it runs in the database.
- `createSighting(input)` stores a user-submitted sighting and returns it with
  `userSubmitted: true`. The server checks required fields, text length,
  coordinate ranges and that the date is real and not in the future. Invalid
  input fails with code `BAD_USER_INPUT` and a `fieldErrors` list, so the form
  can show each message next to its field.

**Pagination: keyset cursors and "load more".** With `LIMIT/OFFSET`, the
database reads and throws away every earlier row before the page it returns,
so each "load more" gets slower the further you go. Instead, the cursor holds
the sort value and id of the last sighting on the page, and the next page asks
for the rows after it, e.g. `WHERE datetime < ? OR (datetime = ? AND id < ?)`
for newest first. For the date sorts MySQL can use the date index to jump
straight there. The id breaks ties, so no sighting is shown twice or skipped
when several share a date, city or shape. Sightings without a city or shape
come last, so their cursor also records that the last row had no value.

It fits a "load more" button, so the client only downloads what it shows, and
Apollo Client merges the pages into one list. The trade-offs are that users
cannot jump to a specific page, and that a cursor only works with the sort it
came from (the server rejects others with `BAD_USER_INPUT`).

**Counting stops at 10,000.** An exact count takes longer the more sightings
match, however the page itself is found. So `totalCount` stops at 10,000,
`totalCountCapped` tells the client there are more, and the list says "10,000+
results". Nobody pages through 10,000 sightings, and it keeps the count fast
for any size of dataset.

**Search uses the indexes.** One `OR` across city, shape and comments makes
MySQL read every row. Instead, each part finds its matches through its own
index (the city and shape indexes and the `FULLTEXT` index on comments) and
`UNION` joins them. That is fast when few sightings match. When very many
match, it is faster to read in date order and stop after one page, so for the
date sorts the server does that once the count shows more than 10,000. City and
shape cannot be read in sorted order, so they always use the indexes.

Measured on the VM database, time on the server for a page and its count:

| Search                     | Before   | After  |
| -------------------------- | -------- | ------ |
| None (front page)          | 231 ms   | 32 ms  |
| "light", newest first      | 336 ms   | 99 ms  |
| "light", city A–Z          | 1,562 ms | 324 ms |
| "hovering" (3,474 matches) | 358 ms   | 60 ms  |
| "phoenix" (638 matches)    | 415 ms   | 8 ms   |
| No matches                 | 1,559 ms | 0 ms   |

## Stored User-Generated Data

The main data users create are their own sighting reports. A report has
the same fields as the sightings in the dataset, which means location, date and
time, shape, duration and a comment. These are stored permanently in the
database.

There are no user accounts, so reports are stored without being tied to a
user. They are marked as user submitted, to tell them apart from the dataset,
and the interface shows this as a "User submitted" label. The label is text
rather than only a color or icon, so it is read by screen readers too.

## Accessibility

We aim for [WCAG 2.2](https://www.w3.org/TR/WCAG22/) level AA.

- **Structure.** Pages use semantic HTML: one `h1` per page, real links and
  buttons, a labelled search form, and a `<label>` for every form field.
- **Keyboard.** Everything can be used with the keyboard, and every control has a
  visible focus ring. Each search result is a single Tab stop. The small maps
  in the list are hidden from the keyboard and screen readers, since the link
  next to them already names the place. The map on the detail page can be
  focused and moved with the arrow keys.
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
rules on the search page, a detail page and the submit form (also with its
errors showing). Each runs at 1280 px and 375 px wide, in light and dark mode,
and the test fails on any violation. It also checks that each page fits
320 px without scrolling sideways. Other e2e tests fill in and submit the form
using only the keyboard. Automated checks don't catch everything: axe can't
work out the contrast of text that overlaps the maps and leaves it for manual
review.

**Known gaps.** The marker on the submit page's map can only be placed with a
mouse or touch, so keyboard users type the latitude and longitude instead.

## Sustainability

### What we do

- **Debounced search.** A search is sent 300 ms after the last keystroke, so
  typing "bright light" (12 keystrokes) sends one request instead of 12. Each
  request costs a database query and a response the user never sees.
- **Search, filter and sort in the database.** The server sends 20 sightings
  per page, not the whole dataset (about 15 MB as CSV). The browser only
  downloads what it shows: the first page and the filter lists are 11 kB.
- **Paging with cursors.** "Load more" asks for the 20 sightings after the
  last one shown. With page numbers (`OFFSET`), MySQL reads and throws away
  every earlier row, so each page costs more than the one before. With a
  cursor, a later page costs the same as the first (for the date sorts).
- **Capped count.** The total stops at 10,000 ("10,000+ results"). Counting
  every match of a broad search means reading every matching row, for a
  number nobody needs exactly.
- **FULLTEXT index on comments.** It works like the index at the back of a
  book: MySQL looks up the word and goes straight to the sightings that
  contain it. Without it, `LIKE '%word%'` reads the comment of every sighting
  on every search, and gets slower as the dataset grows. Together with the
  other search changes, a search for "hovering" went from 358 ms to 60 ms on
  the server (see [GraphQL API Design](#graphql-api-design)). Less time on
  the server means less CPU, and so less energy, per search.
- **Code splitting.** The detail and submit pages are separate files, loaded
  when first visited, so someone who only searches never downloads the submit
  page. Leaflet (50 kB gzipped) is also a separate file. The search page still
  needs it, but the results appear before it arrives.
- **Fewer map tiles.** A map in the result list is only created when its row
  is within 200 px of the screen. The first load fetches 10 tiles (137 kB)
  instead of 72 (about 2 MB) for all 20 maps. Tiles are the largest thing the
  app downloads, and most users don't scroll through every result. They also
  come from OpenStreetMap's volunteer-run servers, which ask apps to limit
  their use. List maps can't be zoomed or dragged, so they fetch no more tiles
  after that.
- **Cache.** Apollo Client keeps each search, filter and sort in memory, and
  the browser keeps the files it has downloaded. Data the browser already has
  is not sent again: going back from a detail page sends no request for the
  list, and a reload transfers 12 kB instead of 354 kB.
- **Compression.** Apache gzips text files. The main JS file is 470 kB, but
  only 145 kB is sent, about 70 % less data to transfer.
- **Dark mode.** Follows the system setting, with a toggle in the header. On
  OLED screens, used in many phones, dark pixels use less power, so the
  battery lasts longer. The map tiles stay light, so the saving is smaller on
  pages with maps.
- **At most one geocoding request per pin.** Pinning a location on the submit
  page sends one request to Nominatim, a free service run by volunteers. Its
  usage policy allows at most one request per second and asks apps not to
  repeat a query. So positions are rounded to 3 decimals (about 100 m) and
  cached for the visit, and pinning the same spot again sends nothing. A new
  pin cancels an unfinished lookup, requests are at least 1 s apart, and typed
  coordinates send nothing.
- **CI does each thing once.** Every CI run uses CPU and network on the VM,
  so it skips work that was already done:
  - A pull request run is cancelled when a newer commit replaces it.
  - The runner is our own VM and keeps its files between runs, so npm
    packages, Node.js and Playwright's Chromium are downloaded once and
    reused.
  - ESLint and Prettier only check files that changed since the last run.
    Locally, linting took 7.9 s without the cache and 1.6 s with it.
  - On a merge to `main`, the deploy job uses the build that was just tested,
    instead of installing and building a second time.

  See [docs/ci-cd.md](docs/ci-cd.md) for the details.

### Measurements

Measured on the deployed site (commit `4576eed`) on 29 October 2026 in
Chromium. Sizes are as transferred (compressed, with headers), as in the
DevTools Network tab.

**First visit** (empty cache, 1280 × 800 window):

| Type       | Search page             | Detail page (`#/sightings/46300`) |
| ---------- | ----------------------- | --------------------------------- |
| HTML       | 1 request, 1 kB         | 1 request, 1 kB                   |
| JavaScript | 3 requests, 195 kB      | 4 requests, 197 kB                |
| CSS        | 3 requests, 10 kB       | 4 requests, 11 kB                 |
| GraphQL    | 2 requests, 11 kB       | 1 request, 0.7 kB                 |
| Map tiles  | 10 requests, 137 kB     | 18 requests, 166 kB               |
| **Total**  | **19 requests, 354 kB** | **28 requests, 375 kB**           |

**After the first visit**, on the search page:

| Action                        | Requests | Transferred                  |
| ----------------------------- | -------- | ---------------------------- |
| Reload                        | 21       | 12 kB (11 kB is GraphQL)     |
| Open a result, then go back   | 20       | 122 kB (119 kB is map tiles) |
| Scroll through all 20 results | 62       | 1.86 MB (all map tiles)      |

**JavaScript bundle** (`npm run build`):

| File                                    | Loaded             | Size     | Gzipped  |
| --------------------------------------- | ------------------ | -------- | -------- |
| `index` (React, Router, Apollo, search) | On every page      | 469.6 kB | 144.7 kB |
| Leaflet and react-leaflet               | With the first map | 159.0 kB | 50.0 kB  |
| `SightingMap`                           | With the first map | 1.6 kB   | 0.9 kB   |
| `SightingDetailPage`                    | On the detail page | 2.7 kB   | 1.1 kB   |
| `SubmitSightingPage`                    | On the submit page | 15.5 kB  | 5.4 kB   |

**Lighthouse 13.5.0**, median of 3 runs. Mobile simulates a mid-range phone
on slow 4G.

| Page   | Device  | Performance | LCP   | Total blocking time | Total size | Requests |
| ------ | ------- | ----------- | ----- | ------------------- | ---------- | -------- |
| Search | Mobile  | 85          | 3.8 s | 200 ms              | 383 KiB    | 24       |
| Search | Desktop | 98          | 0.6 s | 0 ms                | 456 KiB    | 26       |
| Detail | Mobile  | 91          | 3.3 s | 60 ms               | 244 KiB    | 16       |
| Detail | Desktop | 99          | 0.9 s | 0 ms                | 366 KiB    | 30       |

### Known gaps

- Map tiles are the largest cost: 39 % of the search page's first load, and
  1.86 MB more when scrolling through one page of results.
- The `index` file (145 kB gzipped) is loaded on every page, also for users
  who only open a detail page.
- Apache sends no `Cache-Control` header, so how long files are reused is up
  to the browser.

## Technology Choices

The frontend is built with React, TypeScript and Vite. React Router handles
navigation between the search page and the detail pages. Maps are made with
Leaflet through react-leaflet, using map tiles from OpenStreetMap, which is free
and needs no API key.

The backend is a Node.js server written in TypeScript with a GraphQL API. We
use Apollo Server on the backend and Apollo Client in the frontend, since
Apollo is well documented and handles caching of query results for us. The data
is stored in MySQL. The backend and database run directly on the course virtual machine.

We test components with Vitest and React Testing Library, and the GraphQL API
with Node's built-in test runner, both against a faked database and against the
real one. Playwright runs end-to-end tests in a real browser against mocked
GraphQL and geocoding responses, so they need no backend, database or network. ESLint and Prettier keep the
code consistent, and every pull request is reviewed by another group member
before it is merged into main.

## AI Usage

We use AI coding assistants, mainly Claude Code, to generate code, fix bugs and
quality check what we have written. We treat the output as a suggestion and not
as finished work. Everything the AI produces is read through and understood by
the person who uses it before it is committed, and we change or rewrite it when
it does not fit the project.

AI generated code goes through the same checks as the rest of our code. We run
lint, Prettier and the build before committing, and every pull request is
reviewed manually by another group member before it is merged into main. When
AI has contributed to a change, the pull request description says which tool
was used and what it helped with.

The repository contains an AGENTS.md file that describes our tech stack, code
style, accessibility requirements and git workflow. AI tools read this file, so
their suggestions follow the same conventions as the rest of the group.
Decisions about architecture and scope, such as which libraries to add and
which features belong in which issue, are made by the group and not left to the
AI.
