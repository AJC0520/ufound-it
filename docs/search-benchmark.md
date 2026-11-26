# Search scalability benchmark

The search has to stay fast as the data grows. So we measure every search
and sort on a copy of the database with each sighting repeated ten times
(803,420 sightings, **10x**), and run it again after changes to the search.

On the real dataset (80,342 sightings), a whole search request takes well
under a second: "oslo" 15 ms, "hovering" 135 ms, "light" 338 ms (median of
nine, 26 November).

| Date        | What we did                                      | Result at 10x                           |
| ----------- | ------------------------------------------------ | --------------------------------------- |
| 16 November | Page the IDs first, then fetch the rows (#168)   | City and shape sorts 3.5–5 times faster |
| 26 November | Measured again after word-by-word search (#258)  | Found a regression for some words       |
| 26 November | Read in date order for comment-only words (#291) | "hovering" page 2 from 1.7 s to 0.1 s   |
| 26 November | Tried choosing how to search per filter          | Not merged, first pages got slower      |
| 26 November | Count the filter options only when asked (#307)  | "light" page 1 from 17.3 s to 6.5 s     |

## Paging IDs first (#168)

Sorting by city or shape read and sorted every full row before taking one
page. Now the query sorts the IDs first and fetches at most 21 rows.

| 10x, median                  | Before | After |
| ---------------------------- | -----: | ----: |
| No search, city sort, page 2 |  4.5 s | 1.3 s |
| No search, date, first page  |  5.8 s | 0.5 s |
| Country `no`, first page     |  4.2 s | 0.3 s |

All pages are in [search-benchmark-results.csv](search-benchmark-results.csv)
and the query plans in [search-benchmark-plans.txt](search-benchmark-plans.txt).

## The regression from #258, and the fix (#291)

Measured again after #258, searches without words were unchanged, but
"hovering" by date, page 2, went from 56 ms to 1.7 s. `EXPLAIN ANALYZE`
showed why: "hovering" matches no place or shape, so its condition was only
`MATCH`. MySQL then reads all 34,740 matches through the `FULLTEXT` index
and sorts them, instead of reading in date order and stopping after a page.

Writing it as `(MATCH(...)) + 0 > 0` gives the same rows, but MySQL reads in
date order again (`backend/src/db/search-words.ts`). `FORCE INDEX` does not
work here, since `MATCH` needs its `FULLTEXT` index.

| "hovering", 10x | Before fix | After fix |
| --------------- | ---------: | --------: |
| By date, page 2 |   1,743 ms |     97 ms |
| By date, page 1 |      4.4 s |     2.8 s |

Other searches are unaffected: "light" took the same time with and without
the fix (315 and 317 ms) and gave the same rows.

## Measured before merging: choosing per filter

A search with a filter, like "light" in Norway, finds every "light" first and
filters after. Checking each sighting in Norway instead was faster on its
own (3.9 s to 0.3 s for the count), so we built a choice between the two.
It gave the same results, but measured as whole requests, first pages got
5–7 s slower, since the counts then read the whole table at the same time:

| 10x, in turns          | Without |   With |
| ---------------------- | ------: | -----: |
| "light", by date, p. 1 |  10.8 s | 16.0 s |
| "hovering", date, p. 1 |   2.1 s |  6.4 s |

So we did not merge it.

## Counting the filter options only when asked (#307)

The numbers next to each shape and country read every match, so they are
the slowest part of a broad search. They used to run on every request,
also when the query did not ask for them. Now they only run when it does,
and then they start alongside the total, as before. Whole GraphQL
requests for the first page, median, caches emptied first:

| Search         | Data | With the counts | Without |
| -------------- | ---- | --------------: | ------: |
| "bright light" | 1x   |          1.41 s |  0.82 s |
| "light"        | 1x   |          1.14 s |  0.37 s |
| "hovering"     | 1x   |          0.30 s |  0.20 s |
| "light"        | 10x  |          17.3 s |   6.5 s |
| "hovering"     | 10x  |           2.3 s |  0.77 s |

With the counts it takes as long as before. Asking for them in a request
of their own lets the list show first (#308).

## What we learned

- **Measure at a larger scale.** The regression did not show on the real
  data, but was 30 times slower at 10x.
- **Compare versions in turns.** The VM also runs the live site and CI, so
  times vary. Running both versions in turns separates a real difference
  from load.
- **Measure the whole request.** The per-filter choice was faster query by
  query, but slower as a whole.

## Method

Five sorts times seven searches (none, `light`, `hovering`, `phoenix`,
country `no`, `light` in `no`, and no matches). Pages 1 and 2 of 20, one
warm-up and five runs, caches cleared before each first page. Times include
the SSH tunnel from a laptop, not HTTP or rendering. MySQL 8.4 on the VM.
The 10x copy repeats the same places and comments, so it shows more reports,
not more places. Raw results are kept out of Git.

## Repeating it

Needs MySQL 8.0.18+, the SSH tunnel from the [README](../README.md) and
`backend/.env`. Run it when no CI job is running.

```bash
# Make the 10x copy once. Only reads project_2_db, never changes it.
npx tsx --env-file=backend/.env backend/src/benchmark-search.ts --setup --database project_2_10x_benchmark --scale 10

# Measure. Use a new --output name each run; --help lists the options.
npx tsx --env-file=backend/.env backend/src/benchmark-search.ts --database project_2_10x_benchmark --samples 5 --output docs/search-benchmark-10x.json
```
