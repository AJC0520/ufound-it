# Search scalability benchmark

## Outcome (2026-11-16)

Measured all **35 search/sort combinations** on **80,342 sightings (1x)** and
**803,420 sightings (10x)**, then repeated the complete 10x matrix after a
query-only optimization. No schema, index or GraphQL changes were needed.

Commit the [complete timing summary](search-benchmark-results.csv) and
[representative before/after actual plans](search-benchmark-plans.txt).
The CSV retains p50/p95 wall and per-query timings, counts and sample sizes
for all **190 measured page cases**. All three raw runs completed plan capture:
**505 statement plans** in total. The large raw JSON files and their ZIP archive
are preserved locally in `docs/` but ignored by Git; attach the ZIP to a PR or
release if full traces need to be shared. No external copy has been uploaded.

## Repeat the benchmark

Use the existing Node 22+, `tsx` and `mysql2` dependencies and MySQL 8.0.18+
for `EXPLAIN ANALYZE`. Load credentials from `backend/.env`; never commit them.
Run from the repository root with an open connection/tunnel. Agree on a quiet
period: isolated databases still share server CPU, disk and buffer-pool space.

```bash
# Create fresh fixtures only if they do not already exist.
npx tsx --env-file=backend/.env backend/src/benchmark-search.ts --setup --database project_2_1x_benchmark --scale 1
npx tsx --env-file=backend/.env backend/src/benchmark-search.ts --setup --source project_2_1x_benchmark --database project_2_10x_benchmark --scale 10

# Measure the frozen baseline and scaled copy.
npx tsx --env-file=backend/.env backend/src/benchmark-search.ts --database project_2_1x_benchmark --samples 5 --output docs/search-benchmark-1x.json
npx tsx --env-file=backend/.env backend/src/benchmark-search.ts --database project_2_10x_benchmark --samples 5 --output docs/search-benchmark-10x-before.json
```

Repeat the last command after the query change with output
`docs/search-benchmark-10x-after.json`, without changing the fixture or indexes.
Record the revision with `BENCHMARK_REVISION`. Use `--help` for targeted
`--scenario` / `--sort` runs, `--later-page 10`, or read-only source measurement.

Setup requires SELECT plus target creation/population permissions and spare
server disk space. It refuses existing targets, requires a separate name ending
in `_benchmark`, never changes the source and never drops databases. DDL failure
can leave a partial target for an administrator to remove. Never delete
`project_2_db` as cleanup. Do not use Docker.

Setup copies locations, shapes and sightings, including indexes, then repeats
sightings with offset IDs and runs `ANALYZE TABLE`. User keys/favorites are not
copied, creator IDs become NULL and foreign-key constraints are not copied.
Dates, comments, locations and shapes repeat: this models more reports at
existing places, not tenfold geographic diversity or write performance.

## Method and environment

- Five sorts: `DATE_DESC`, `DATE_ASC`, `POSTED_DESC`, `CITY_ASC`, `SHAPE_ASC`.
- Seven scenarios: unfiltered; `light`; `hovering`; `phoenix`; country `no`;
  `light` plus `no`; and the absent term `zzzzqqqq-no-such-word`.
- Page size 20, pages 1 and 2, one warmup and five samples. Exhausted second
  pages are skipped (1x has 60 page cases; each 10x run has 65).
- Facet cache cleared before each first page; later pages reuse facets and
  cursor counts. Buffer pool is not flushed. SQL timings include the SSH
  round trip; this does not measure HTTP, Apollo Client or rendering.
- JSON and actual plans are captured after timing. Every finished combination
  prints progress and atomically saves samples; every plan is checkpointed.
  `timingsComplete` / `plansComplete` mark completion. Automatic resume is not
  implemented; use a new output name to preserve an interrupted run.
- MySQL `8.4.13-0ubuntu0.26.04.2`, 128 MiB InnoDB buffer pool, 256 KiB sort
  buffer, 16 MiB temporary/heap-table limits. Client: Windows, Node `v24.13.0`,
  i7-12700H. Both fixtures: 32,915 locations and 29 shapes.
- The owner supplied the 10x fixture. The approved 1x run read the live source
  using `--read-only-source`, not a frozen copy. Runs were before then after,
  not interleaved. Concurrent workload, server hardware and source edits were
  not controlled; small differences are not statistically established.
- Base revision: `6b382718d6d3ca5dbac27a750014aa316686ce07` plus this issue's
  working-tree changes. Representative SQL and run metadata are in the plans
  file. Five samples make nearest-rank p95 the slowest sample.

## Key results

10x p50 milliseconds; page rows measure only the page query, while wall rows
include counts and uncached facets. Concurrent query times must not be added.

| Workload                           | Before |  After |
| ---------------------------------- | -----: | -----: |
| Unfiltered city, page 2            | 4538.4 | 1265.3 |
| Unfiltered shape, page 2           | 4481.5 |  909.3 |
| Unfiltered date, first-page wall   | 5814.2 |  531.1 |
| Country `no`, first-page date wall | 4214.7 |  291.7 |
| `light`, city page 2               | 7132.5 | 6102.0 |
| `hovering`, city page 2            | 2705.4 | 2941.6 |
| `light` plus `no`, date page 2     | 3700.8 | 3816.7 |

City/shape page selection slowed about **9.6x** from 1x to 10x, exceeding the
200 ms / 2x investigation trigger (not a product SLO). Plans showed full scans
of 803,420 sighting rows, both dimension lookups and a sort before the limit.

The resolver now sorts and limits **IDs first**, with active filters and cursor
seeks inside the derived table, then hydrates at most **21 full rows** and
repeats the order. The unfiltered candidates use covering location/shape
indexes; actual city/shape plan times fell from **4825/4792 ms** to
**1103/1066 ms**. Removing unused dimension joins from facets/counts also lets
unfiltered facets use covering indexes; actual shape/country facet times fell
from **10179/4051 ms** to **682/854 ms**. These separate plan executions are
not the concurrent client sample timings.

## Trade-offs and validation

- No new persistent storage or index-maintenance cost. The bounded derived
  table and outer sort add overhead on small results. City/shape still sort
  all matching narrow candidates; this is not index-ordered name paging.
- Not every case improves: `hovering` city/shape later pages rose about 9%/5%;
  some country-only later pages rose 3-10 ms. At 10x, `hovering` crosses the
  10,000 count cap and changes the existing date-query strategy.
- Broad FULLTEXT searches remain expensive: `light` materializes 259,540
  globally deduplicated IDs before country filtering. `light` plus `no` has
  only 110 matches but still costs about 3.8 seconds per later page. Filter
  pushdown/shared search work is a follow-up, not a claimed improvement here.
- NULL/empty-last ordering, ID tie-breaks, self-excluding facets and old
  count-snapshot cursors are preserved. The harness checks stable counts,
  no duplicate IDs, no repeated later-page count and paged/prefix equality.
- Build, lint and formatting passed; **143 backend tests passed**, 9 skipped.
  Focused real-DB checks passed **7/7 on each fixture**, including five-sort
  paging and complete Norwegian city/shape traversal against original SQL.
  All 35 matrix comparisons and 505 saved statement plans were validated.
