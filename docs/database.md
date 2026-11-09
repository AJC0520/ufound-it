# Database

The sightings are stored in MySQL 8 on the course VM. This page covers the
table design, how to set up the database and import the dataset, and how to
change an existing database.

## Schema

The tables are created by `backend/db-design/create-tables.sql`. Dashed lines
and tables marked "(planned)" are not used yet.

```mermaid
erDiagram
    LOCATIONS |o--o{ UFO_SIGHTINGS : "where"
    SHAPES |o--o{ UFO_SIGHTINGS : "what"
    UFO_SIGHTINGS ||..o{ FAVORITES : "saved as (planned)"
    UFO_SIGHTINGS }o..o| USERS : "reported by (planned)"
    FAVORITES }o..|| USERS : "saved by (planned)"

    UFO_SIGHTINGS {
        int UFO_SIGHTING_ID PK
        datetime SIGHTING_DATETIME "indexed"
        int LOCATION_ID FK
        int SHAPE_ID FK
        int DURATION_SECONDS
        int DURATION_HOURS_MIN
        text COMMENTS "FULLTEXT index"
        datetime DATE_POSTED "indexed"
        decimal LATITUDE
        decimal LONGITUDE
        int CREATED_BY_USER_ID FK
        boolean IS_USER_SUBMITTED
    }
    LOCATIONS {
        int LOCATION_ID PK
        varchar CITY "unique with STATE and COUNTRY"
        varchar STATE "indexed"
        varchar COUNTRY "indexed"
    }
    SHAPES {
        int SHAPE_ID PK
        varchar NAME UK
    }
    USERS["USERS (planned)"] {
        int USER_ID PK
        varchar USERNAME UK
        varchar EMAIL UK
        varchar PASSWORD_HASH
        timestamp CREATED_AT
    }
    FAVORITES["FAVORITES (planned)"] {
        int USER_ID PK, FK
        int UFO_SIGHTING_ID PK, FK
        timestamp CREATED_AT
    }
```

- **Locations and shapes have their own tables.** The 80,000 sightings share
  about 24,000 places and 30 shapes, so each is stored once. The filter lists
  are read straight from these tables.
- **Indexes match the queries.** The `SIGHTING_DATETIME` index serves the
  newest and oldest sorts, the `DATE_POSTED` index serves the "Recently
  submitted" sort, and both serve keyset paging. The city, state, country and shape indexes serve search and
  filters, and the `FULLTEXT` index serves word search (see
  [Search uses the indexes](api.md#search-uses-the-indexes)).
- **`IS_USER_SUBMITTED`** tells reports from the app apart from the NUFORC
  dataset. It is separate from `CREATED_BY_USER_ID`, since reports can be
  sent without logging in.
- **`USERS` and `FAVORITES` are not used yet.** They are a start on the
  [planned user profiles](../README.md#planned-user-profiles). `USERS` was
  made for logins, so it will change to fit anonymous users with a secret key.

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
80,328 accepted sightings, 165 country codes and 322 estimated countries. Four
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
```

`create-tables.sql` already includes the schema migrations, and a new import
already does the [country enrichment](#country-enrichment).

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

**On the copy at `/home/user/project-2`,** which has `data/`,
`db-design/` and `db-installation/` without a `backend/` folder: copy the files
there from the repository root in PowerShell, then run the same steps from that
folder with `backend/` left out of every path. Do not rerun the install script
or import the dataset again.

```powershell
$vm = "user@your-vm.example.com:/home/user/project-2"
ssh user@your-vm.example.com "mkdir -p /home/user/project-2/db-design/migrations"
scp backend/db-design/migrations/002-fill-countries.py "$vm/db-design/migrations/"
scp backend/data/country_lookup.py backend/data/requirements.txt backend/data/ne_10m_admin_0_countries.geojson backend/data/cleanAndInsertDatatoDb.py backend/data/test_cleanAndInsertDatatoDb.py "$vm/data/"
```
