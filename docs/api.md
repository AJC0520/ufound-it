# GraphQL API

The schema is in `backend/src/schema.ts`, and the database queries are in
`backend/src/db/`: `sighting-search.ts` for the list and its filter
counts, `sighting-clusters.ts` for the map, `sighting-writes.ts` for
creating, editing and deleting, `sighting-sql.ts` for the SQL and cursors
they share, and `search-words.ts` for matching search words and suggesting
spellings.

**Errors.** The errors the API throws itself have a code, such as
`BAD_USER_INPUT`, `FORBIDDEN` or `RATE_LIMITED`, and a message meant for
users. Any other error, such as a failed database query, reaches the client
as `INTERNAL_SERVER_ERROR` with a general message, since the original can
name tables and columns. `formatError` in `schema.ts` does this, and logs the
original error, so it shows in `journalctl -u ufound-it-backend` on the VM.

## Operations

- `sighting(id)` returns one sighting, or null if it does not exist.
- `sightings(search, filter, sort, first, after)` returns one page of
  sightings. It all runs in the database.
  - **Search** requires every word, each in the city, state, country,
    shape or comments, so "oslo norway" works.
  - **Suggestion:** a corrected spelling when the search finds nothing, such
    as "trondheim" for "tronheim", or null.
  - **Filters:** shapes, countries, state, dates (`dateFrom`, `dateTo`) and
    `bounds`, an area on the map. A sighting must match one of the chosen
    shapes, one of the chosen countries, and every other filter.
  - **Dates** are real days written as `YYYY-MM-DD`, and both ends are
    included. Anything else, such as `not-a-date`, `2020-02-30` or an empty
    string, fails with `BAD_USER_INPUT` and a message that names the field.
    Leave a date out, or send `null`, for no limit. The same goes for
    `sightingClusters`.
  - **Sort:** newest (`DATE_DESC`, default), oldest (`DATE_ASC`), recently
    submitted (`POSTED_DESC`), city (`CITY_ASC`) or shape (`SHAPE_ASC`).
  - **Paging:** `first` is the page size, 20 by default and at most 100.
    `after` is the cursor where the next page starts (see
    [Pagination](#pagination-keyset-cursors-and-load-more)).
  - **Counts:** `totalCount` stops at 10,000, and `totalCountCapped` says
    there are more. `shapeCounts` and `countryCounts` give the number next to
    each option in the filter lists. A list ignores its own selection, so
    shapes you have not picked don't show 0.
- `sightingClusters(search, filter, zoom, bounds)` groups sightings that are
  close together, for the map on the search page. The map then shows a few
  hundred points instead of 80,000.
  - It takes the same `search` and `filter` as `sightings`. `zoom` is the
    map's zoom level, and `bounds` is the area on screen.
  - Each group has a position, a `count`, and the `sightingId` of one
    sighting in it (the sighting itself if `count` is 1).
  - `exact` is true when every sighting in the group is at the same spot,
    often the centre of a town. Zooming in can't split those, so the app
    shows them as a list instead.
  - `city`, `state` and `country` are those of the place with the most
    sightings in the group, in the country most of them are in. So a group
    around Chicago is named Chicago, and a group mostly in Minnesota is not
    named after Winnipeg just across the border. The app names the group by
    how far in the map is zoomed: the continent, then the country, the U.S.
    state, and the city when close in. Continents are looked up from the
    country code in the app, so this sends no geocoding requests.
  - A zoomed-out view takes under a second. Finding the sighting nearest
    each group's centre instead, as the app did before, meant sorting every
    sighting and took 4.2 s.
  - At most 1,000 groups are returned. Answers are kept for ten minutes,
    since grouping reads every match and the first view is the same for
    everyone. They are cleared when a sighting is added, edited or deleted.
- `createSighting(input)` stores a user-submitted sighting and returns it with
  `userSubmitted: true`. The server checks the same rules as the report form,
  so nothing the form blocks can be stored by calling the API directly:
  required fields, text length, coordinate and duration ranges, that the date
  is real, from 1900 or later and not in the future, that `country` is an ISO
  3166-1 code from the form's list, that `shape` is one the `shapes` query
  returns (users cannot add new shapes), and that `state` is only given for
  `us`. The rules are in `backend/src/validate-sighting.ts`. Invalid
  input fails with code `BAD_USER_INPUT` and a `fieldErrors` list, so the form
  can show each message next to its field. It needs a user key (see
  `createAnonymousUser`), and fails with `UNAUTHENTICATED` without one. It is
  rate limited, see below.
- `updateSighting(id, input)` changes a sighting, with the same checks as
  `createSighting`. It keeps the submission date, the owner and
  `userSubmitted`. `deleteSighting(id)` removes one and returns its id. Both
  only work for the user who reported it, and fail with `FORBIDDEN` for
  anyone else, without a key, or for an id that does not exist. Neither is
  rate limited, since each can only change the user's own sightings.
- `createAnonymousUser` creates a user and returns a key the client sends as
  `Authorization: Bearer <key>`. It is rate limited too. A `User` has only an
  `id` and `createdAt`, since users are anonymous and have no name or email.
- `me` returns the user whose key is in the `Authorization` header, or null.
  `me.sightings(first, after)` returns a page of that user's sightings, most
  recently submitted first, with `totalCount` and `pageInfo`. `first` is 20 by
  default and at most 100. It pages like `sightings` below, so the profile
  only loads what it shows however many reports a user has.
- `favoriteSighting(id)` and `unfavoriteSighting(id)` save and remove a
  favorite of the current user, who is recognised by the key in the
  `Authorization` header. Doing either twice is not an error. Without a key
  they fail with `UNAUTHENTICATED`, and an id that does not exist fails with
  `NOT_FOUND`. Both return the sighting. Favorites are kept in the `FAVORITES`
  table, one row for each user and sighting.
- `me.favorites(first, after)` returns a page of the sightings the user has
  saved, the most recently saved first, with `totalCount` and `pageInfo`, like
  `me.sightings`. `Sighting.favoritedByMe` says if the current user has saved
  one, and is `false` without a key. A response asks the database once for all
  of its sightings, not once for each.
- `shapes` returns every shape in the database, and `countries` every
  country code that has a sighting, for the filter lists.
- `placeSuggestion(search)` corrects misspelled city and country names in a
  place search, such as "Trondheim, Norway" for "Trondhiem, Norway", or
  returns null. The report form asks for it when its place search finds
  nothing, since Nominatim only finds exact names. It only knows the places
  that have sightings, and never suggests a shape (see
  [Spelling suggestions](#spelling-suggestions)).
- `onThisDay(month, day)` returns how many sightings there have been on a date
  in any year, and the oldest three with a description. The date comes from the
  client, since today depends on where the user is. Answers are kept for an
  hour for each date, since finding a day of the year reads every date, and are
  dropped when a sighting is added, edited or deleted.
- `health` returns "ok" when the server is up. It does not touch the
  database, and the deploy check calls it first.

## Rate limits on submissions

Anyone can submit sightings, so the server limits how often one IP address
can do it, to make automated spam harder:

| Mutation              | Limit per IP address |
| --------------------- | -------------------- |
| `createSighting`      | 30 an hour           |
| `createAnonymousUser` | 30 an hour           |

30 is chosen to balance stopping abuse with room for demos and grading. A
normal visitor creates one user and a few sightings, far below the limit. But
local testing, grading scripts and demos from a shared campus network can send
many submissions from one address, and a lower limit could lock them out by
accident. 30 an hour still stops a script from flooding the database.

A limit per user would not be enough, since a new user is one
`createAnonymousUser` call away. That is why creating users is limited too.
Submissions that fail validation do not count. Over the limit, the mutation
fails with code `RATE_LIMITED`, a message that says how many minutes to wait,
and `retryAfterSeconds` in the error extensions. The HTTP status stays 200,
like for other GraphQL errors, so the client gets the message.

**How the client IP is found.** On the VM, Apache passes the request on to the
backend, so every connection comes from localhost. Apache adds the real client
address to the end of the `X-Forwarded-For` header. The server uses that last
entry only, since a client can put any address in the header before it reaches
Apache. A request that does not come from localhost has not passed through
Apache, so the server uses its connection address and ignores the header. This
is in `backend/src/rate-limit.ts`.

**Limits of the rate limiter:**

- The counts are kept in memory, so they reset when the backend restarts, for
  example on every deploy. They would not be shared between several backend
  processes, but the VM runs one.
- Everyone behind the same address shares a limit, like people on one school
  or office network.
- Someone with many addresses can still send more, for example with a range of
  IPv6 addresses, since each address is counted on its own.
- Each address gets a fixed hour from its first request, so up to twice the
  limit can get through around the end of one hour and the start of the next.
- In development, the Vite proxy does not set `X-Forwarded-For`, so every
  request counts as `127.0.0.1`.

## Uncertain locations

`Sighting.locationUncertain` is true when the city names another country
than `country`, e.g. `demming (canada)` stored in `us`. Usually the dataset
placed the sighting in a same-named town elsewhere, so the country and the
position may both be wrong. The app shows "Location uncertain" for these. It
is set by the import and migration 006, not worked out per request, and is
false for submitted sightings. See
[Where locations come from](database.md#where-locations-come-from).

## Pagination: keyset cursors and "load more"

With `LIMIT/OFFSET`, the
database reads and throws away every earlier row before the page it returns,
so each "load more" gets slower the further you go. Instead, the cursor holds
the sort value and id of the last sighting on the page, and the next page asks
for the rows after it, e.g. `WHERE datetime < ? OR (datetime = ? AND id < ?)`
for newest first. For the date sorts MySQL can use the `SIGHTING_DATETIME` or
`DATE_POSTED` index to jump straight there. The id breaks ties, so no sighting
is shown twice or skipped when several share a date, city or shape. That
matters most for the submission date: NUFORC posted reports in batches, so
up to 1,510 sightings share one. Sightings without a city or shape come last,
so their cursor also records that the last row had no value.

Before the `DATE_POSTED` index, every page sorted by submission date read and
sorted all 80,340 rows, measured on the VM: 73 ms for the first page, 78 ms for
a later one and 96 ms with a country filter. With the index MySQL reads only
the 11 rows of the page, and the first page takes 0.1 ms, the same as the
sighting date sort.

It fits a "load more" button, so the client only downloads what it shows, and
Apollo Client merges the pages into one list. The trade-offs are that users
cannot jump to a specific page, and that a cursor only works with the sort it
came from (the server rejects others with `BAD_USER_INPUT`).

`me.sightings` uses the same cursors as the `POSTED_DESC` sort, limited to the
user's own rows. Its `totalCount` is exact, since the index MySQL keeps for the
`CREATED_BY_USER_ID` foreign key finds a user's rows without reading the rest.

`me.favorites` pages the same way, but its cursor is the time the favorite was
saved and the sighting's id, since that is the order of the list. Its
`totalCount` is exact too, because the primary key of `FAVORITES` starts with
the user.

## Counting stops at 10,000

An exact count takes longer the more sightings
match, however the page itself is found. So `totalCount` stops at 10,000,
`totalCountCapped` tells the client there are more, and the list says
"Showing 10 of 10,000+ results". Nobody pages through 10,000 sightings, and it keeps the count fast
for any size of dataset.

The first page's count is carried in its opaque cursors and reused on later
pages, including whether it is capped. Loading more does not run another
total-count query, and the displayed count stays stable even if sightings
are added while paging. Start without `after` to refresh the count. These
cursors are bound to the search, filters and sort; changing them requires a
new first page. Older cursors without count information are counted once,
then the returned cursors carry that count forward.

Facet counts are separate: `shapeCounts` and `countryCounts` are exact and
uncapped, since the filter options need counts across all matching sightings.
They are counted with the first page and kept for an hour, and later pages
of the same search reuse them. They are dropped when a sighting is added,
edited or deleted.

## Search uses the indexes

One `OR` across city, shape and comments makes MySQL read every row, so
each part uses its own index and `UNION` joins the matches. With more than
10,000 matches and a date sort, reading in date order and stopping after one
page is faster, so the server does that instead.

Time on the VM database for a page and its count, with one `OR` and with
the indexes. This was measured when the search still matched the whole
search as one phrase. The current word-by-word search is measured in the
next section, and how it scales to ten times the data in
[the search benchmark](search-benchmark.md).

| Search                     | One `OR` | Indexes |
| -------------------------- | -------- | ------- |
| None (front page)          | 231 ms   | 32 ms   |
| "light", newest first      | 336 ms   | 99 ms   |
| "light", city A–Z          | 1,562 ms | 324 ms  |
| "hovering" (3,474 matches) | 358 ms   | 60 ms   |
| "phoenix" (638 matches)    | 415 ms   | 8 ms    |
| No matches                 | 1,559 ms | 0 ms    |

### Searching word by word

A sighting matches if every word is in its comments, or some word names its
place or shape. One `FULLTEXT` search finds the first case, and one lookup
per place or shape word finds the second. The server keeps the locations and
shapes in memory and matches words against them itself, since finding "york"
in "new york" with `'% york%'` cannot use an index.

Whole request from a laptop against the VM database, median of nine runs,
matches in brackets:

| Search           | One phrase  | Word by word |
| ---------------- | ----------- | ------------ |
| "oslo"           | 10 ms (9)   | 12 ms (9)    |
| "oslo norway"    | 9 ms (2)    | 14 ms (8)    |
| "new york"       | 23 ms (663) | 61 ms (671)  |
| "san fr"         | 29 ms (684) | 41 ms (225)  |
| "fireball texas" | 15 ms (7)   | 75 ms (24)   |
| "the ufo in NY"  | 167 ms      | 132 ms (237) |
| "hovering"       | 117 ms      | 115 ms       |
| "light"          | 424 ms      | 511 ms       |
| "bright light"   | 244 ms      | 620 ms       |

"bright light" costs more because it now also finds sightings of the shape
"light" with "bright" in the comments.

**Why word by word.** Matching the whole search as one phrase could not
combine fields, so "fireball texas" found 7 sightings and "oslo norway" 2.
Word by word, each word can match its own field and country names work, so
they find 24 and 8. It also makes searches more precise: "san fr" finds 225
instead of 684, since every word has to match. The cost is more work for
searches with several words, up to 5 times as long ("fireball texas", 15 to
75 ms), but every search on the real data still takes under a second. At
ten times the data it caused one regression, which is fixed (see
[the search benchmark](search-benchmark.md)).

### Spelling suggestions

When a search finds nothing, the server compares each unknown word of four
letters or more with the place, shape and country names in memory, allowing
one or two typos ("lihgt" → "light"). The corrected search is only suggested
if it finds something. The filters are left out of that check, so a
misspelled search with a filter still gets its correction, even if the
corrected search and the filters together find nothing. Words in the
comments are not corrected.

`placeSuggestion` uses the same matching, but only with city and country
names, so a place search for "circel" is not turned into the shape "circle".
It keeps the rest of the text as typed, capitals and commas included, since
the report form searches for it again. It reads nothing from the database,
and text over 100 characters is not checked.
