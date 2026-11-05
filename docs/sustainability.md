# Sustainability

## What we do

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
  the server (see [the API docs](api.md#search-uses-the-indexes)). Less time on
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

## Known gaps

- Map tiles are the largest cost: 39 % of the search page's first load, and
  1.86 MB more when scrolling through one page of results.
- The `index` file (145 kB gzipped) is loaded on every page, also for users
  who only open a detail page.
- Apache sends no `Cache-Control` header, so how long files are reused is up
  to the browser.
