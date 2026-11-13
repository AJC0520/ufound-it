# Sustainability

## What we do

- **Debounced search.** A search is sent 300 ms after the last keystroke, so
  typing "bright light" (12 keystrokes) sends one request instead of 12. Each
  request costs a database query and a response the user never sees.
- **Search, filter and sort in the database.** The server sends 10 sightings
  per page, not the whole dataset (about 15 MB as CSV). The browser only
  downloads what it shows: the first page and the filter lists are 11 kB.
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
- **Code splitting.** The detail and submit pages are separate files, loaded
  when first visited, so someone who only searches never downloads the submit
  page. Leaflet (50 kB gzipped) is also a separate file, and only the detail
  and submit pages load it. The search page doesn't, since the maps in its
  results are pictures (see the next point).
- **Fewer map tiles.** Map tiles are the largest thing the app downloads, and
  they come from OpenStreetMap's volunteer-run servers, which ask apps to limit
  their use. Each result used to have a Leaflet map, which fetched three or
  four tiles. Now each shows a small picture of the same size (240 × 180 px),
  made from the one to four tiles around the sighting, with a pin whose tip is
  exactly at its centre. The tile addresses are worked out from the latitude
  and longitude (`src/utils/map-tile.ts`), so nothing is drawn or stored by us.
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
  - Leaflet is no longer loaded on the search page, 44 kB less JavaScript
    (gzipped) on screens wide enough to have shown maps before.
  - The pictures are credited to OpenStreetMap under the list.
  - Every map and the pictures load tiles from one host,
    `tile.openstreetmap.org`, so a tile seen in one place is taken from the
    browser's cache in the next. The maps used to spread them over the a., b.
    and c. subdomains, which OpenStreetMap no longer recommends: each was its
    own cache entry and its own connection.
  - The detail page keeps the interactive map.
- **Cache.** Apollo Client keeps each search, filter and sort in memory, and
  the browser keeps the files it has downloaded. Data the browser already has
  is not sent again: going back from a detail page sends no request for the
  list, and a reload transfers 12 kB instead of 354 kB.
- **Compression.** Apache gzips text files. The main JS file is 470 kB, but
  only 145 kB is sent, about 70 % less data to transfer.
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

## Measurements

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

**Result list thumbnails, before and after.** The tables above are from the
deployed site before this change, and still describe it. Because they can't be
repeated until the new version is deployed, the change was measured separately
on a local build, with the same method for both versions: Chromium, a 1280 × 800
window, an empty cache, the real OpenStreetMap tiles, and the 20 newest
sightings in the dataset (with their real positions) as one list of results,
which is two pages of 10. The pictures load by row, so the size of a page does
not change the tile numbers.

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

**JavaScript bundle** (`npm run build`):

| File                                    | Loaded             | Size     | Gzipped  |
| --------------------------------------- | ------------------ | -------- | -------- |
| `index` (React, Router, Apollo, search) | On every page      | 469.6 kB | 144.7 kB |
| Leaflet and react-leaflet               | Detail, submit     | 159.0 kB | 50.0 kB  |
| `SightingMap`                           | On the detail page | 1.6 kB   | 0.9 kB   |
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

## Known gaps

- Map tiles are still the largest cost on the detail page (166 kB for the
  interactive map). On the search page they went from 39 % of the first load
  and 1.86 MB when scrolling to a few tiles per result (see the table above),
  but the deployed site hasn't been measured since.
- The `index` file (145 kB gzipped) is loaded on every page, also for users
  who only open a detail page.
- Apache caches fingerprinted Vite build assets for one year as immutable,
  while the app entry page is revalidated and GraphQL responses are not
  stored. This reuses unchanged assets across visits without leaving users
  on a stale deployment.
