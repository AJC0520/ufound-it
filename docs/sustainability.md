# Sustainability

## What we do

- **Debounced search.** A search is sent 300 ms after the last keystroke, so
  typing "bright light" (12 keystrokes) sends one request instead of 12. Each
  request costs a database query and a response the user never sees.
- **Search, filter and sort in the database.** The server sends 10 sightings
  per page, not the whole dataset (about 15 MB as CSV). The browser only
  downloads what it shows: the first page of results, the filter options and
  "On this day" are three requests and 3.7 kB.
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
  page sends no requests at all, and a reload transfers 5 kB instead of
  247 kB.
- **Compression.** Apache gzips the HTML, CSS and JavaScript files and the
  GraphQL responses. The JavaScript every page loads is 508 kB, but only
  161 kB is sent, 68 % less. A page of 10 sightings is 7,020 bytes
  uncompressed and 1,548 bytes gzipped, 78 % less, and every search, filter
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

Measured on the deployed site, commit `038ed42`, on 26 November 2026. The
site's `index.html` named the same files as `npm run build` at that commit,
so the site ran exactly that code.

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
| JavaScript   | 7 requests, 162 kB      | 7 requests, 162 kB      | 12 requests, 218 kB     | 9 requests, 213 kB      |
| CSS          | 2 requests, 8 kB        | 2 requests, 8 kB        | 6 requests, 18 kB       | 4 requests, 17 kB       |
| GraphQL      | 3 requests, 3.7 kB      | 3 requests, 3.7 kB      | 1 request, 0.6 kB       | 4 requests, 6.6 kB      |
| Map tiles    | 2 requests, 59 kB       | none                    | 12 requests, 113 kB     | 12 requests, 51 kB      |
| Google Fonts | none                    | none                    | none                    | none                    |
| **Total**    | **16 requests, 247 kB** | **14 requests, 188 kB** | **33 requests, 364 kB** | **31 requests, 302 kB** |

The tiles on the search page depend on where the first results are. The
newest sightings were close together and shared two tiles, so this number
changes as new sightings are reported.

No request went to any host other than the site itself and
`tile.openstreetmap.org`. Nominatim is only used on the submit page, when a
location is pinned or searched for, so none of these steps contacts it.

**After the first visit**, on the search page (desktop):

| Action                        | Requests | Transferred                                                     |
| ----------------------------- | -------- | --------------------------------------------------------------- |
| Reload                        | 16       | 5 kB (3.7 kB is GraphQL, the files come from the cache)         |
| Open the first result         | 21       | 287 kB (220 kB is map tiles, 66 kB the detail page and Leaflet) |
| Go back to the results        | 0        | 0 kB                                                            |
| Scroll through all 20 results | 30       | 563 kB (561 kB is map tiles)                                    |

Scrolling fetched 29 different tiles, each of them once.

**Compared with 29 October 2026** (commit `4576eed`, measured by hand in the
DevTools Network tab, before the wordmark had its font):

| Desktop                   | 29 October           | 26 November         | Change |
| ------------------------- | -------------------- | ------------------- | ------ |
| First visit               | 19 requests, 354 kB  | 16 requests, 247 kB | −30 %  |
| Scroll through 20 results | 62 requests, 1.86 MB | 30 requests, 563 kB | −70 %  |
| Detail page, first visit  | 28 requests, 375 kB  | 33 requests, 364 kB | −3 %   |

The first visit now also loads the wordmark's font (13 kB) and a third
GraphQL request for "On this day", but less JavaScript, gzipped GraphQL and
fewer tiles. Part of the drop is the tiles, which depend on the first
results (see above). A reload went from 12 kB to 5 kB, since the GraphQL
responses are now gzipped (11 kB then, 3.7 kB now). Opening a result isn't
compared, since its tiles depend on which sighting happens to be first.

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

**JavaScript bundle** (`npm run build` at `038ed42`, 26 November 2026,
the build that is deployed). Vite names a chunk that several pages share
after one of its modules, so `countries` is mostly Apollo Client and `lib`
is React Router.

| File                                                         | Loaded                   | Size     | Gzipped  |
| ------------------------------------------------------------ | ------------------------ | -------- | -------- |
| `index` (React and the search page)                          | On every page            | 378.1 kB | 117.1 kB |
| `lib` (React Router)                                         | On every page            | 38.0 kB  | 13.7 kB  |
| `countries` (mostly Apollo Client)                           | On every page            | 63.4 kB  | 18.8 kB  |
| `use-auth`, `jsx-runtime`, `SightingList`, `format-sighting` | On every page            | 28.1 kB  | 11.1 kB  |
| Leaflet, react-leaflet and the marker icon                   | Map view, detail, submit | 161.1 kB | 50.3 kB  |
| `SightingClusterMap`                                         | Map view                 | 11.6 kB  | 5.2 kB   |
| `SplashScene`                                                | When the animation plays | 12.5 kB  | 4.5 kB   |
| `SightingDetailPage`                                         | Detail page              | 6.0 kB   | 2.3 kB   |
| `SubmitSightingPage`                                         | Submit and edit pages    | 20.3 kB  | 7.0 kB   |
| `ProfilePage`                                                | Profile page             | 5.5 kB   | 2.3 kB   |

What every page loads went from 144.7 kB gzipped on 29 October to
161.6 kB on 14 November and 160.7 kB now. The small pieces (`BackLink`,
`EditSightingPage`, `FeedbackMessage`, `NotFoundPage`) are left out;
together they are under 4 kB gzipped.

**Lighthouse 13.5.0** in Chrome 158, median of 3 runs. Mobile simulates a
mid-range phone on slow 4G. The VM has no HTTPS, and a new Chrome profile
now tries HTTPS first, which makes Lighthouse fail with `NO_FCP`. So it was
run with
`--chrome-flags="--headless=new --disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable,HttpsFirstModeV2ForTypicallySecureUsers"`.
Desktop runs add `--preset=desktop`.

| Page   | Device  | Performance | LCP   | Total blocking time | Total size | Requests |
| ------ | ------- | ----------- | ----- | ------------------- | ---------- | -------- |
| Search | Mobile  | 73          | 2.4 s | 125 ms              | 184 KiB    | 15       |
| Search | Desktop | 100         | 0.6 s | 0 ms                | 242 KiB    | 18       |
| Detail | Mobile  | 91          | 3.2 s | 17 ms               | 285 KiB    | 28       |
| Detail | Desktop | 99          | 0.8 s | 0 ms                | 356 KiB    | 36       |

The search page on mobile loads as fast as before, but loses points for
layout shift: 0.57 in two of the three runs. The third run, with 0.06,
scored 94. Two things change height after the page is first drawn and push
the filters and results down: the "On this day" cards when they arrive, and
the "Loading filter options..." line when it goes away. Whether that
happens before or after the first paint depends on how fast the API
answers, so it varies between runs. On 14 November it scored 94, before
phones showed "On this day".

[#332](https://github.com/AJC0520/ufound-it/issues/332) reserves the
space instead. The count under "On this day" always has its line, and on
phones three empty cards hold the cards' place until they arrive. The filter
loading text is only read by screen readers, and the Shape and Country lists
say "Loading options..." while they are empty. While the results load, their
message is a screen high, so the footer is not pushed off the screen either.
On a local build, three mobile runs went from a layout shift of 0.57, 0.06
and 0.06 (scores 70, 93, 93) to 0.003 in each (92, 93, 88). The table above
is from before the fix and is measured again once it is deployed.

On 29 October the search page scored 85 on mobile (LCP 3.8 s, 383 KiB) and
98 on desktop (456 KiB). The detail page scored 91 and 99, with 244 and
366 KiB.

## Known gaps

- Map tiles are still the largest single cost: a quarter of the search
  page's first visit on desktop, almost a third of the detail page, and
  almost all of the 563 kB for scrolling through 20 results.
- A search with fewer results than fill a screen still moves the footer up
  once when they arrive, since a screen's height is kept free for them.
- The JavaScript every page loads (161 kB gzipped) includes the search
  page, so someone who only opens a link to a detail page downloads it too.
- A reload asks for every GraphQL query again (9.6 kB, 3.7 kB gzipped),
  since Apollo's cache is only kept in memory. That keeps the results fresh.
- Apache adds `-gzip` to the ETag of a compressed `index.html`, but doesn't
  recognise that ETag when the browser sends it back. So a reload downloads
  `index.html` again (1.3 kB) instead of getting a `304 Not Modified`. Apache's
  `DeflateAlterETag` setting can change this.
