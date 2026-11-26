# Sustainability

## What we do

- **Debounced search.** A search is sent 300 ms after the last keystroke, so
  typing "bright light" (12 keystrokes) sends one request instead of 12. Each
  request costs a database query and a response the user never sees.
- **Search, filter and sort in the database.** The server sends 10 sightings
  per page, not the whole dataset (about 15 MB as CSV). The browser only
  downloads what it shows: the first page of results, the filter options and
  "On this day" are three requests and 21 kB.
- **Paging with cursors.** "Load more" asks for the 10 sightings after the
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
  the server (see [the API docs](api.md#search-uses-the-indexes)). Less time on
  the server means less CPU, and so less energy, per search.
- **Index on the day of the year.** "On this day" asks for a date in any
  year. Filtering on `MONTH()` and `DAY()` of the date can't use an index, so
  each call read the whole table, and got slower with every new sighting.
  Generated columns for the month and day, with an index, let MySQL read only
  that day's sightings: 1,206 instead of 80,328 for July 4, and 0.4 ms instead
  of 37 ms for the count. The answer is still cached for an hour, but the
  cache is emptied whenever a sighting is created, edited or deleted, so many
  calls still reach the database.
- **Code splitting.** The detail, submit, profile and edit pages, the map view
  and the start page's animation are separate files, loaded when first
  needed, so someone who only searches never downloads the submit page.
  Leaflet (45 kB gzipped) is also a separate file, and only the map view and
  the detail and submit pages load it. The result list doesn't, since the
  maps in its rows are pictures (see the next point).
- **Fewer map tiles.** Map tiles are the largest thing the app downloads, and
  they come from OpenStreetMap's volunteer-run servers, which ask apps to limit
  their use. Each result used to have a Leaflet map, which fetched three or
  four tiles. Now each shows a small picture of the same size (240 × 180 px),
  made from the one to four tiles around the sighting, with a pin whose tip is
  exactly at its centre. The tile addresses are worked out from the latitude
  and longitude (`frontend/src/utils/map-tile.ts`), so nothing is drawn or
  stored by us.
  The details:
  - A window centred on a position is cut from 3.3 tiles on average at
    240 × 180 px (2.25 at 128 × 128 and 4 at 256 × 256).
  - The zoom is low (5), so a tile covers about 1,000 km and neighbouring
    sightings share tiles, which the browser fetches once. It was the best
    balance between cost and how much of the surroundings is shown (see the
    table below).
  - A picture is only loaded once its row is within 200 px of the screen. The
    browser's own `loading="lazy"` starts over a thousand pixels ahead, which
    in a trial fetched most of a page's tiles on the first screen. Phones show
    no pictures in the rows at all, so they load no tiles there.
  - Users who have asked for less data (`Save-Data`) get no pictures.
  - Every map and the pictures load tiles from one host,
    `tile.openstreetmap.org`, so a tile seen in one place is taken from the
    browser's cache in the next. The maps used to spread them over the a., b.
    and c. subdomains, which OpenStreetMap no longer recommends: each was its
    own cache entry and its own connection.
  - The detail page keeps the interactive map, and the pictures are credited
    to OpenStreetMap under the list.
- **Cache.** Apollo Client keeps each search, filter and sort in memory, and
  the browser keeps the files it has downloaded. Apache marks the build's
  fingerprinted files (their names change with their content) as immutable
  for a year. The entry page is checked again on every visit, so a new
  deployment reaches users at once, and GraphQL responses are not stored.
  Data the browser already has is not sent again: going back from a detail
  page sends no requests at all, and a reload transfers 22 kB instead of
  324 kB.
- **Compression.** Apache gzips the HTML, CSS and JavaScript files and the
  GraphQL responses. The JavaScript every page loads is 507 kB, but only
  162 kB is sent, 68 % less. A page of 10 sightings is 3,499 bytes
  uncompressed and 1,168 bytes gzipped, 67 % less, and every search, filter
  and "Load more" sends one. Apollo Client asks for
  `application/graphql-response+json`, not `application/json`, so Apache
  compresses both types. The deploy checks that a request with Apollo's
  `Accept` header comes back gzipped.
- **Dark mode.** Follows the system setting, with a toggle in the header. On
  OLED screens, used in many phones, dark pixels use less power, so the
  battery lasts longer. In dark mode the map tiles are darkened with a CSS
  filter too, so the maps don't light up the screen.
- **At most one geocoding request per pin.** Pinning a location on the submit
  page sends one request to Nominatim, a free service run by volunteers. Its
  usage policy allows at most one request per second and asks apps not to
  repeat a query. So positions are rounded to 3 decimals (about 100 m) and
  cached for the visit, and pinning the same spot again sends nothing. A new
  pin cancels an unfinished lookup, requests are at least 1 s apart, and typed
  coordinates send nothing. The place search on the same page follows the
  same policy: it searches only when the user presses Enter or the button,
  never while typing, shares the one request per second with the pin lookups
  and caches answers for the visit, ignoring case and extra spaces.
- **Typos in the place search are fixed by our own server.** Nominatim
  only finds exact names. When a search finds nothing, the form asks our
  backend for a corrected spelling (`placeSuggestion`), which it finds in
  memory: one small request, only after a failed search. We chose this over
  Photon, a free OpenStreetMap search that handles typos itself, to avoid
  depending on another outside service with no uptime guarantee. The cost
  is that only places with sightings can be suggested.
- **No third-party requests for the font.** The wordmark's font (Bricolage
  Grotesque ExtraBold) used to come from Google Fonts: two requests to two
  other domains, each needing its own connection (about 65 ms each in a test
  from here), 22,392 bytes in all, and Google learned about every visit. The
  app now serves it itself, cut down to basic Latin: one request to our own
  origin and 12,644 bytes, 44 % less. The file is preloaded, so the wordmark
  doesn't wait for the stylesheet first, and `font-display: swap` shows the
  text in the system font until it arrives. The font is licensed under the
  SIL Open Font License 1.1, which allows this. The license text is in
  `frontend/src/assets/fonts/OFL.txt`, and an e2e test fails if any page
  requests Google Fonts again.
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

  See [ci-cd.md](ci-cd.md) for the details.

- **Real-database tests that don't walk the whole table.** The API tests
  against the real database (`schema.db.test.ts`) run against the VM's
  production MySQL. Two of them paged through all 80,328 sightings for two
  sorts: about 1,600 sort queries with joins on the server that serves the
  site, and 274 of the suite's 279 s. A test that pages through one
  country's 77 sightings and compares them exactly with SQL already covered
  the same thing, so they were removed. The suite now takes about 7 s.

## Measurements

Measured on the deployed site, commit `08aaeb5`, on 14 November 2026. The
site's `index.html` named the same files as `npm run build` at that commit,
so the site ran exactly that code.

**Changed since then.** The numbers below were not measured again after two
later changes. Both make the GraphQL rows differ from what the site sends
now:

- **GraphQL compression**
  ([#250](https://github.com/AJC0520/ufound-it/issues/250), which
  only reached the app with
  [#292](https://github.com/AJC0520/ufound-it/pull/292)). The
  GraphQL responses below were sent uncompressed. Gzipped they are about a
  third of the size (see Compression above), so a first visit to the search
  page now transfers roughly 14 kB less.
- **"On this day" on phones**
  ([#243](https://github.com/AJC0520/ufound-it/issues/243)). It was
  hidden below 761 px, which is why the phone column has one GraphQL request
  less. Phones now show it as short cards, which adds that request (about
  1.7 kB uncompressed) to the phone column and to Lighthouse's mobile run.

**How it was measured.** Sizes are as transferred (compressed, with
headers), the way the DevTools Network tab counts them. Every first visit
starts with a new browser profile, so the cache is empty. A step ends when
the network has been quiet for 2 seconds. The browser was Chromium 156
(Playwright's), in a 1280 × 800 window, or 390 × 844 for the phone. On the
search page, one profile does these steps in order:

1. Open `http://your-vm.example.com/project2/` (first visit).
2. Reload.
3. Open the first result, then go back.
4. Scroll to the end of the first 10 results, press "Load more", and scroll
   to the end of the next 10.

The detail page (`#/sightings/46300`) and the map view (`#/?view=map`) are
each opened once in a new profile.

**First visit** (empty cache):

| Type         | Search, desktop         | Search, phone           | Detail, desktop         | Map view, desktop       |
| ------------ | ----------------------- | ----------------------- | ----------------------- | ----------------------- |
| HTML         | 1 request, 1.3 kB       | 1 request, 1.3 kB       | 1 request, 1.3 kB       | 1 request, 1.3 kB       |
| Font (ours)  | 1 request, 13 kB        | 1 request, 13 kB        | 1 request, 13 kB        | 1 request, 13 kB        |
| JavaScript   | 6 requests, 163 kB      | 6 requests, 163 kB      | 11 requests, 216 kB     | 8 requests, 213 kB      |
| CSS          | 2 requests, 7 kB        | 2 requests, 7 kB        | 5 requests, 16 kB       | 4 requests, 16 kB       |
| GraphQL      | 3 requests, 21 kB       | 2 requests, 19 kB       | 1 request, 0.7 kB       | 4 requests, 33 kB       |
| Map tiles    | 4 requests, 119 kB      | none                    | 12 requests, 113 kB     | 12 requests, 51 kB      |
| Google Fonts | none                    | none                    | none                    | none                    |
| **Total**    | **17 requests, 324 kB** | **12 requests, 203 kB** | **31 requests, 360 kB** | **30 requests, 328 kB** |

No request went to any host other than the site itself and
`tile.openstreetmap.org`. Nominatim is only used on the submit page, when a
location is pinned or searched for, so none of these steps contacts it.

**After the first visit**, on the search page (desktop):

| Action                        | Requests | Transferred                                                     |
| ----------------------------- | -------- | --------------------------------------------------------------- |
| Reload                        | 17       | 22 kB (21 kB is GraphQL, the files come from the cache)         |
| Open the first result         | 18       | 215 kB (152 kB is map tiles, 53 kB the detail page and Leaflet) |
| Go back to the results        | 0        | 0 kB                                                            |
| Scroll through all 20 results | 34–37    | 630 kB (612 kB is map tiles)                                    |

Scrolling fetched 30 different tiles. The few extra requests, which vary
between runs, are tiles that two pictures asked for at once. The second one
is answered from the cache (under 1 kB in all).

**Compared with 29 October 2026** (commit `4576eed`, measured by hand in the
DevTools Network tab, before the wordmark had its font):

| Desktop                   | 29 October           | 14 November            | Change |
| ------------------------- | -------------------- | ---------------------- | ------ |
| First visit               | 19 requests, 354 kB  | 17 requests, 324 kB    | −8 %   |
| Scroll through 20 results | 62 requests, 1.86 MB | 34–37 requests, 630 kB | −66 %  |
| Detail page, first visit  | 28 requests, 375 kB  | 31 requests, 360 kB    | −4 %   |

The first visit now also loads the wordmark's font (13 kB) and a third
GraphQL request for "On this day", but less JavaScript and fewer tiles. A
reload went from 12 kB to 22 kB, almost all of it GraphQL (11 kB then,
21 kB now). Opening a result isn't compared, since its tiles depend on which
sighting happens to be first.

**Result list thumbnails, before and after.** When the pictures replaced the
Leaflet maps in the rows, the change was measured on a local build before it
was deployed, with the same method for both versions: Chromium, a 1280 × 800
window, an empty cache, the real OpenStreetMap tiles, and the 20 newest
sightings in the dataset (with their real positions) as one list of results,
which is two pages of 10. The pictures load by row, so the size of a page does
not change the tile numbers. The deployed site's list above shows other
sightings, so its tile numbers differ.

| Result list, desktop                  | One Leaflet map per row | One small picture per row |
| ------------------------------------- | ----------------------- | ------------------------- |
| First screen                          | 12 tiles, 283 kB        | 11 tiles, 198 kB          |
| Scroll through all 20 results         | 72 tiles, 2,095 kB      | 21 tiles, 421 kB          |
| JavaScript for the search page (gzip) | 197 kB                  | 153 kB                    |

That is 30 % less on the first screen and 80 % less when scrolling through all
results. The 20 sightings are in 20 different places, but they needed 21 tiles
for 20 pictures, because sightings close to each other share them. The same
page with other settings, for all 20 results:

| Zoom | Window    | Tiles | Transferred |
| ---- | --------- | ----- | ----------- |
| 4    | 240 × 180 | 16    | 167 kB      |
| 5    | 240 × 180 | 21    | 421 kB      |
| 5    | 160 × 160 | 19    | 356 kB      |
| 5    | 128 × 128 | 17    | 348 kB      |
| 6    | 240 × 180 | 45    | 1,069 kB    |

A lower zoom shares many more tiles between sightings, which makes it the
cheapest. Zoom 4 is the lightest, but one picture would cover about 1,800 km,
too much to tell where in a country a sighting is. A smaller picture than the
maps had would cost less, but was not wanted. A picture with the position at
its centre can't be made from one tile, since the position can be anywhere in
its tile. An earlier version with one tile and a dot wherever it fell was
cheaper (16 tiles, 464 kB at zoom 6), but the dot was often at the edge.

**JavaScript bundle** (`npm run build` at `101461d`, 26 November 2026,
the build that is deployed). Vite names a chunk that several pages share
after one of its modules, so `countries` is mostly Apollo Client.

| File                                                                   | Loaded                   | Size     | Gzipped  |
| ---------------------------------------------------------------------- | ------------------------ | -------- | -------- |
| `index` (React, Router, search page)                                   | On every page            | 376.1 kB | 117.8 kB |
| `countries` (mostly Apollo Client)                                     | On every page            | 101.4 kB | 32.0 kB  |
| `use-document-title`, `jsx-runtime`, `SightingList`, `format-sighting` | On every page            | 29.7 kB  | 12.7 kB  |
| Leaflet, react-leaflet and the marker icon                             | Map view, detail, submit | 159.1 kB | 48.8 kB  |
| `SightingClusterMap`                                                   | Map view                 | 11.6 kB  | 5.2 kB   |
| `SplashScene`                                                          | When the animation plays | 12.5 kB  | 4.5 kB   |
| `SightingDetailPage`                                                   | Detail page              | 5.3 kB   | 2.1 kB   |
| `SubmitSightingPage`                                                   | Submit and edit pages    | 19.4 kB  | 6.6 kB   |
| `ProfilePage`                                                          | Profile page             | 5.1 kB   | 2.1 kB   |

What every page loads went from 144.7 kB gzipped on 29 October to
161.6 kB on 14 November and 162.4 kB now. The small pieces (`BackLink`,
`DeleteSightingButton`, `EditSightingPage`) are left out; together they are
under 3 kB gzipped.

**Lighthouse 13.5.0** in Chrome 157, median of 3 runs. Mobile simulates a
mid-range phone on slow 4G. The VM has no HTTPS, and a new Chrome profile
now tries HTTPS first, which makes Lighthouse fail with `NO_FCP`. So it was
run with
`--chrome-flags="--headless=new --disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable,HttpsFirstModeV2ForTypicallySecureUsers"`.
Desktop runs add `--preset=desktop`.

| Page   | Device  | Performance | LCP   | Total blocking time | Total size | Requests |
| ------ | ------- | ----------- | ----- | ------------------- | ---------- | -------- |
| Search | Mobile  | 94          | 2.6 s | 137 ms              | 199 KiB    | 13       |
| Search | Desktop | 100         | 0.6 s | 0 ms                | 317 KiB    | 20       |
| Detail | Mobile  | 90          | 3.3 s | 3 ms                | 281 KiB    | 26       |
| Detail | Desktop | 100         | 0.8 s | 0 ms                | 352 KiB    | 34       |

On 29 October the search page scored 85 on mobile (LCP 3.8 s, 383 KiB) and
98 on desktop (456 KiB). The detail page scored 91 and 99, with 244 and
366 KiB.

## Known gaps

- Map tiles are still the largest single cost: 37 % of the search page's
  first visit on desktop, a third of the detail page, and almost all of the
  630 kB for scrolling through 20 results.
- The JavaScript every page loads (162 kB gzipped) includes the search
  page, so someone who only opens a link to a detail page downloads it too.
- A reload asks for every GraphQL query again (21 kB before compression),
  since Apollo's cache is only kept in memory. That keeps the results fresh.
- Apache adds `-gzip` to the ETag of a compressed `index.html`, but doesn't
  recognise that ETag when the browser sends it back. So a reload downloads
  `index.html` again (1.3 kB) instead of getting a `304 Not Modified`. Apache's
  `DeflateAlterETag` setting can change this.
