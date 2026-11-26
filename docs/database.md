# Database

The sightings are stored in MySQL 8 on the course VM. This page covers the
table design, how to set up the database and import the dataset, and how to
change an existing database.

For isolated 1x/10x fixtures, timings and query plans, see the
[search scalability benchmark](search-benchmark.md).

## Schema

The tables are created by `backend/db-design/create-tables.sql`.

```mermaid
erDiagram
    LOCATIONS |o--o{ UFO_SIGHTINGS : "where"
    SHAPES |o--o{ UFO_SIGHTINGS : "what"
    UFO_SIGHTINGS ||--o{ FAVORITES : "saved as"
    UFO_SIGHTINGS }o--o| USERS : "reported by"
    FAVORITES }o--|| USERS : "saved by"

    UFO_SIGHTINGS {
        int UFO_SIGHTING_ID PK
        datetime SIGHTING_DATETIME "indexed"
        int LOCATION_ID FK
        int SHAPE_ID FK
        int DURATION_SECONDS
        int DURATION_HOURS_MIN
        text COMMENTS "FULLTEXT index"
        datetime DATE_POSTED "indexed"
        decimal LATITUDE "indexed with LONGITUDE"
        decimal LONGITUDE
        int CREATED_BY_USER_ID FK
        boolean IS_USER_SUBMITTED
    }
    LOCATIONS {
        int LOCATION_ID PK
        varchar CITY "unique with STATE and COUNTRY, NULL counted as empty"
        varchar STATE "indexed"
        varchar COUNTRY "indexed"
        boolean LOCATION_UNCERTAIN
    }
    SHAPES {
        int SHAPE_ID PK
        varchar NAME UK
    }
    USERS {
        int USER_ID PK
        varchar KEY_HASH UK "SHA-256 of the key"
        timestamp CREATED_AT
    }
    FAVORITES {
        int USER_ID PK, FK
        int UFO_SIGHTING_ID PK, FK
        timestamp CREATED_AT
    }
```

- **Locations and shapes have their own tables.** The 80,000 sightings share
  about 33,000 places and 30 shapes, so each is stored once. The filter lists
  are read straight from these tables.
- **Indexes match the queries.** The `SIGHTING_DATETIME` index serves the
  newest and oldest sorts, the `DATE_POSTED` index serves the "Recently
  submitted" sort, and both serve keyset paging. Search finds the matching
  places and shapes in memory, then reads their sightings through the
  `LOCATION_ID` and `SHAPE_ID` indexes. The state and country indexes serve
  the filters, and search words that match over 1,000 places, such as "us".
  The `FULLTEXT` index serves word search in the comments (see
  [Search uses the indexes](api.md#search-uses-the-indexes)), and the
  `LATITUDE`, `LONGITUDE` index serves the map and the map area filter,
  which ask for a box of positions.
- **`IS_USER_SUBMITTED`** tells reports from the app apart from the NUFORC
  dataset. It is separate from `CREATED_BY_USER_ID`, since reports sent
  before anonymous users were added have no user.
- **`LOCATION_UNCERTAIN`** marks places whose city names another country
  than `COUNTRY` (see [Where locations come from](#where-locations-come-from)).
  It is on `LOCATIONS`, since it follows from the city and country alone.
- **`USERS` holds the [anonymous users](../README.md#anonymous-users).** A
  user is only an id, the hash of a secret key and when it was made. There
  is no name, email or password, so `USERS` has no columns for them.
  Migration 008 removed the `EMAIL` and `USERNAME` columns that were made
  for logins, which nothing set or showed.
- **`KEY_HASH` holds the SHA-256 hash of the user's key**, never the key
  itself. The key is 32 random bytes, so it cannot be guessed and a slow
  password hash is not needed. Every request with a key looks the user up by
  this hash through its unique index, which takes well under 1 ms. Keys made
  before migration 007 were hashed with PBKDF2 and no longer match; the app
  then creates a new user on the next submission, and the old user loses
  edit rights to its earlier sightings.
- **`FAVORITES` has one row for each user and saved sighting.** Its primary
  key is (`USER_ID`, `UFO_SIGHTING_ID`), so a sighting can't be saved twice,
  and a user's favorites are found without reading the others. `CREATED_AT`
  orders the list on the profile. Deleting a sighting or a user removes their
  favorites too (`ON DELETE CASCADE`).

## Setup (once, on the VM)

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

`insert` reads the password from `~/.config/project_2/mysql.cnf`; use
`--mysql-config` for another file. For a database that already has data, do
not import again; use the [migrations](#database-migrations) instead, which
keep sighting IDs, submissions and favorites.

### Country enrichment

`clean` and `insert` fill in missing countries from the coordinates, using the
bundled
[Natural Earth 1:10m country borders](https://www.naturalearthdata.com/downloads/10m-cultural-vectors/10m-admin-0-countries/).

- **Codes** are lowercase two-letter codes like `nz`, matching the dataset's
  `us`, `ca`, `gb`, `au` and `de`, which are kept as they are. Natural Earth's
  `ISO_A2_EH` field also gives codes like `fr`, `no` and `xk` (Kosovo).
- **City names** lose matching country notes: `gisborne (new zealand)` becomes
  `gisborne`, while local notes like `(nsw)` stay.
- **Points outside every border** (offshore, or in disputed areas without a
  code) get the nearest country by longitude/latitude distance. These
  estimates are listed as warnings in the issues CSV (or on stderr for an older
  clean file) and need human review; a code is not proof of jurisdiction.
  Without coordinates, a missing country stays blank.
- **Offline.** No AI, network requests or geocoding API. The borders are only
  used by the Python tools, not shipped to the browser.

### Where locations come from

Each NUFORC row has a free-text city, a state, a country and coordinates.
They are not equally reliable:

- **City and state** are what the witness wrote, sometimes with a country in
  brackets, like `demming (canada)`.
- **Coordinates** were not reported by witnesses. Whoever built the dataset
  looked them up from the city name, so a city that shares its name with a
  place elsewhere can be put in the wrong place.
- **Country** is in the CSV for 70,662 rows. For 9,347 it was blank and is
  found from the coordinates, and for 322 it is the nearest-border estimate
  above.

When the coordinates went to the wrong place, the country followed them, and
the city ends up naming another country than the stored one. Of the 80,328
accepted rows, **206** are like that. They have three causes:

| Cause                                                     | Example                                                             |
| --------------------------------------------------------- | ------------------------------------------------------------------- |
| Coordinates in a same-named place far away (most of them) | `demming (canada)` placed in Deming, New Mexico, and stored as `us` |
| A same-named town just across a border                    | `haren (netherlands)` placed in Haren, Germany                      |
| The note itself is wrong                                  | `buenos aires (brazil)`, which is in Argentina                      |

The import sets `LOCATION_UNCERTAIN` on these places, and lists each as a
warning in the issues CSV. The app then shows "Location uncertain" and a note
on the detail page, rather than a city and country that look like they
agree. The city is kept as written, since it is the most reliable part.

**Limits.**

- **Territories are not flagged.** A city noted as a territory of the stored
  country, like `vega baja (puerto rico)` in `us`, or the other way around,
  like `st. helier (jersey channel islands) (uk/england)` in `je`, names the
  same place.
- **Only bracket notes are checked.** A city without a country note cannot
  show a conflict, even when its coordinates are wrong.
  `mayaguez (puerto rico)`, for example, is placed in West Virginia but is
  not flagged, since Puerto Rico is part of the US.
- **Two-letter notes are ignored**, since `(ca)` or `(in)` is usually a US
  state, not Canada or India.
- **Submitted sightings are not checked** yet. The form fills in the city and
  country from the map, but the user can change them afterwards.

`backend/data/ne_10m_admin_0_countries.geojson` is the unmodified
[Natural Earth v5.1.2 file](https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_10m_admin_0_countries.geojson),
which is [public domain](https://www.naturalearthdata.com/about/terms-of-use/).
SHA-256: `239eec57ac17f100a11e2536cffc56752c318b50ae765b0918ff7aab4ce8f255`.

### Testing the import

With the Python environment from the setup active:

```bash
python3 -m unittest discover -s backend/data -p 'test_*.py'
```

The tests cover country borders, offshore estimates, cleaning city names,
safe migration planning and every accepted row of the real CSV. The CSV gives
80,328 accepted sightings, 165 country codes, 322 estimated countries and 206
uncertain locations. Four
malformed rows are rejected; check the rejected-row report instead of importing
them anyway. CI does not run these tests.

## Database migrations

CI never changes the database. A change to an existing database is a file in
`backend/db-design/migrations/`, run once by hand on the VM **before** merging
the code that needs it. The app user cannot change tables, so it runs as root:

```bash
sudo mysql project_2_db < backend/db-design/migrations/001-add-comments-fulltext.sql
sudo mysql project_2_db < backend/db-design/migrations/003-add-date-posted-index.sql
sudo mysql project_2_db < backend/db-design/migrations/004-add-position-index.sql
sudo mysql project_2_db < backend/db-design/migrations/005-add-location-uncertain.sql
sudo mysql project_2_db < backend/db-design/migrations/007-add-key-hash-index.sql
sudo mysql project_2_db < backend/db-design/migrations/008-trim-users.sql
sudo mysql project_2_db < backend/db-design/migrations/009-unique-locations-without-state.sql
```

009 first merges locations that are the same place except for a missing
state or country, by moving their sightings to the oldest of them, then
changes the unique key so a missing value counts as `''`. Without it, two
submissions for the same city with no state at the same time could each
create a location.

008 is the exception: run it right **after** the deploy of the code that
needs it has finished. It renames `PASSWORD_HASH` to `KEY_HASH`, which the old
code reads and the new code does not, so there is no order without a short
gap. Until it has run, requests with a key fail, so a user cannot submit, edit
or favorite, or see their profile.

`create-tables.sql` already includes the schema migrations, and a new import
already does the [country enrichment](#country-enrichment) and sets
`LOCATION_UNCERTAIN`.

### 002: Fill countries and clean city names

A data-only migration: `002-fill-countries.py` reads the **live database** and
writes SQL that applies the same country lookup as a new import. CI does not
run it.

```bash
# With the Python environment from the setup active
python3 -m unittest discover -s backend/data -p 'test_*.py'

# Back up first. Keep it private: it includes user data. Use a new
# filename if one already exists.
umask 077
sudo mysqldump --single-transaction project_2_db > ~/project_2_db-before-countries.sql

# Only reads the database (use --mysql-config for another client config).
# Writes the SQL and an audit CSV, and refuses to overwrite either.
python3 backend/db-design/migrations/002-fill-countries.py --output /tmp/002-fill-countries.sql

# Review the audit CSV, especially rows with estimated=True (q to quit)
less -S /tmp/002-fill-countries.csv

# Apply, without --force
sudo mysql --default-character-set=utf8mb4 project_2_db < /tmp/002-fill-countries.sql
```

**What it changes.** In one transaction it creates or reuses locations and
updates only each sighting's `LOCATION_ID`. Sighting IDs, comments,
submissions, favorites and users are untouched, shared location rows are not
overwritten (so sightings that shared one can get different countries), and
old locations are kept. Existing country codes are kept.

**Check the result.** The SQL prints `updated_sightings`, which should match
the plan, and `unresolved_with_coordinates`, which must be **0**. Rows changed
since the plan was made are skipped; if the counts are off, generate a new
plan to a new file and apply that. Running it again is safe and should find
nothing to change. Then check through the deployed API:

```bash
curl -fsS http://localhost/project2/graphql \
   -H 'content-type: application/json' \
   --data '{"query":"{ countries sightings(filter: {country: \"nz\"}, search: \"gisborne\", first: 5) { totalCount edges { node { id city country } } } }"}'
```

`countries` should include `nz`, and the results should include `gisborne`
with country `nz`. Reload the app to refresh its filter list. Keep the backup
and audit CSV until it is verified, since rolling back the code does not undo
data changes.

**If you run this from a folder on the VM without `backend/`,** for example
one that only has `data/`, `db-design/` and `db-installation/`, copy the files
there from the repository root in PowerShell, then run the same steps from that
folder with `backend/` left out of every path. Do not rerun the install script
or import the dataset again. Use a folder in your own home directory, since
other users' home directories are not readable, and not `/srv/ufound-it`,
which only holds the built backend that CI deploys. Set your NTNU username and
the path to that folder on the VM once at the top:

```powershell
$user = "<your-username>"
$dir = "<path-to-project-on-the-vm>"
$vm = "$user@your-vm.example.com"
ssh $vm "mkdir -p $dir/db-design/migrations"
scp backend/db-design/migrations/002-fill-countries.py "${vm}:$dir/db-design/migrations/"
scp backend/data/country_lookup.py backend/data/requirements.txt backend/data/ne_10m_admin_0_countries.geojson backend/data/cleanAndInsertDatatoDb.py backend/data/test_cleanAndInsertDatatoDb.py "${vm}:$dir/data/"
```

### 005 and 006: Flag uncertain locations

`005-add-location-uncertain.sql` adds the `LOCATION_UNCERTAIN` column, with
every place set to false. `006-flag-uncertain-locations.py` is a data-only
migration like 002: it reads the **live database** and writes SQL that flags
the places whose city names another country (see
[Where locations come from](#where-locations-come-from)). Run both before
merging the code, since the API reads the column.

```bash
# With the Python environment from the setup active
python3 -m unittest discover -s backend/data -p 'test_*.py'

umask 077
sudo mysqldump --single-transaction project_2_db > ~/project_2_db-before-location-flags.sql

sudo mysql project_2_db < backend/db-design/migrations/005-add-location-uncertain.sql

# Only reads the database. Writes the SQL and an audit CSV, and refuses to
# overwrite either.
python3 backend/db-design/migrations/006-flag-uncertain-locations.py --output /tmp/006-flag-uncertain-locations.sql

# Check the planned places (q to quit)
less -S /tmp/006-flag-uncertain-locations.csv

sudo mysql --default-character-set=utf8mb4 project_2_db < /tmp/006-flag-uncertain-locations.sql
```

**What it changes.** In one transaction it sets `LOCATION_UNCERTAIN` on the
planned places, and only where their city and country are unchanged since the
plan was made. Nothing else is touched. It also clears the flag on a place
that no longer conflicts, so running it again is safe and finds nothing to
change.

**Check the result.** The SQL prints `updated_locations`, which should match
the plan, and `uncertain_locations`, the total now flagged. For the NUFORC
data that is 188 places, holding the 206 sightings, since sightings at the
same place share one row. To roll back the code, the column can stay, since the
old code does not read it.
