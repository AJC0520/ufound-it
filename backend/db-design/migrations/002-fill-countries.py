#!/usr/bin/env python3
"""Generate a reviewable, transactional country backfill from the live database."""

from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "data"))

from cleanAndInsertDatatoDb import run_mysql, sql_value
from country_lookup import enrich_location


AUDIT_COLUMNS = (
    "sighting_id", "location_id", "old_city", "state", "old_country",
    "latitude", "longitude", "city", "country", "estimated",
)
SOURCE_QUERY = """
SELECT JSON_OBJECT(
    'sighting_id', S.UFO_SIGHTING_ID, 'location_id', S.LOCATION_ID,
    'old_city', COALESCE(L.CITY, ''), 'state', L.STATE,
    'old_country', L.COUNTRY, 'latitude', S.LATITUDE, 'longitude', S.LONGITUDE
)
FROM UFO_SIGHTINGS S LEFT JOIN LOCATIONS L ON L.LOCATION_ID = S.LOCATION_ID
ORDER BY S.UFO_SIGHTING_ID;
"""


def plan_changes(rows: list[dict]) -> list[dict]:
    changes = []
    for row in rows:
        latitude = None if row["latitude"] is None else str(row["latitude"])
        longitude = None if row["longitude"] is None else str(row["longitude"])
        country = row["old_country"] or None
        city, country, estimated = enrich_location(
            row["old_city"], country, latitude, longitude
        )
        if city != row["old_city"] or country != (row["old_country"] or None):
            changes.append({**row, "city": city, "country": country, "estimated": estimated})
    return changes


def build_migration_sql(changes: list[dict]) -> str:
    statements = [
        "CREATE TEMPORARY TABLE TMP_COUNTRY_BACKFILL ("
        "SIGHTING_ID INT PRIMARY KEY, OLD_LOCATION_ID INT NULL, "
        "OLD_CITY VARCHAR(255), STATE VARCHAR(255), OLD_COUNTRY VARCHAR(255), "
        "LATITUDE DECIMAL(9,6), LONGITUDE DECIMAL(9,6), "
        "CITY VARCHAR(255), COUNTRY VARCHAR(255)) "
        "ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;",
        "START TRANSACTION;",
    ]
    for start in range(0, len(changes), 250):
        values = []
        for change in changes[start:start + 250]:
            fields = (
                change["sighting_id"], change["location_id"], change["old_city"],
                change["state"], change["old_country"],
                None if change["latitude"] is None else str(change["latitude"]),
                None if change["longitude"] is None else str(change["longitude"]),
                change["city"], change["country"],
            )
            values.append("(" + ",".join(sql_value(value) for value in fields) + ")")
        statements.append("INSERT INTO TMP_COUNTRY_BACKFILL VALUES\n" + ",\n".join(values) + ";")
    statements.extend([
        "INSERT INTO LOCATIONS (CITY, STATE, COUNTRY) "
        "SELECT DISTINCT T.CITY, T.STATE, T.COUNTRY FROM TMP_COUNTRY_BACKFILL T "
        "WHERE NOT EXISTS (SELECT 1 FROM LOCATIONS L WHERE L.CITY = T.CITY "
        "AND L.STATE <=> T.STATE AND L.COUNTRY <=> T.COUNTRY);",
        "UPDATE UFO_SIGHTINGS S JOIN TMP_COUNTRY_BACKFILL T "
        "ON T.SIGHTING_ID = S.UFO_SIGHTING_ID "
        "LEFT JOIN LOCATIONS OLD ON OLD.LOCATION_ID = S.LOCATION_ID "
        "SET S.LOCATION_ID = (SELECT MIN(L.LOCATION_ID) FROM LOCATIONS L "
        "WHERE L.CITY = T.CITY AND L.STATE <=> T.STATE AND L.COUNTRY <=> T.COUNTRY) "
        "WHERE S.LOCATION_ID <=> T.OLD_LOCATION_ID "
        "AND S.LATITUDE <=> T.LATITUDE AND S.LONGITUDE <=> T.LONGITUDE "
        "AND BINARY COALESCE(OLD.CITY, '') = BINARY T.OLD_CITY "
        "AND BINARY OLD.STATE <=> BINARY T.STATE "
        "AND BINARY OLD.COUNTRY <=> BINARY T.OLD_COUNTRY;",
        "SELECT ROW_COUNT() AS updated_sightings;",
        "COMMIT;",
        "DROP TEMPORARY TABLE TMP_COUNTRY_BACKFILL;",
        "SELECT COUNT(*) AS unresolved_with_coordinates FROM UFO_SIGHTINGS S "
        "LEFT JOIN LOCATIONS L ON L.LOCATION_ID = S.LOCATION_ID "
        "WHERE S.LATITUDE IS NOT NULL AND S.LONGITUDE IS NOT NULL "
        "AND (L.COUNTRY IS NULL OR L.COUNTRY = '');",
    ])
    return "\n".join(statements) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--database", default="project_2_db")
    parser.add_argument("--mysql-config", type=Path, default=Path.home() / ".config/project_2/mysql.cnf")
    parser.add_argument("--output", type=Path, required=True, help="New SQL file to review and run manually")
    args = parser.parse_args()
    try:
        if args.output.suffix.lower() != ".sql":
            raise ValueError("Output must be a new .sql file")
        report = args.output.with_suffix(".csv")
        if args.output.exists() or report.exists():
            raise ValueError("SQL or audit CSV already exists; choose a new output filename")
        result = run_mysql(args.database, args.mysql_config, SOURCE_QUERY)
        if result.returncode:
            raise RuntimeError(result.stderr.strip() or "Could not read sightings")
        changes = plan_changes([json.loads(line) for line in result.stdout.splitlines() if line])
        with args.output.open("x", encoding="utf-8", newline="\n") as destination:
            destination.write(build_migration_sql(changes))
        with report.open("x", encoding="utf-8", newline="") as destination:
            writer = csv.DictWriter(destination, fieldnames=AUDIT_COLUMNS)
            writer.writeheader()
            writer.writerows(changes)
        print(f"Planned updates: {len(changes)}; nearest-border estimates: {sum(row['estimated'] for row in changes)}")
        print(f"Review {args.output} and {report}; no database rows have been changed.")
        return 0
    except (OSError, ValueError, RuntimeError) as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())