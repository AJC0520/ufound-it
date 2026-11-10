#!/usr/bin/env python3
"""Generate a reviewable, transactional LOCATION_UNCERTAIN backfill from the live database."""

from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "data"))

from cleanAndInsertDatatoDb import run_mysql, sql_value
from country_lookup import location_conflicts


AUDIT_COLUMNS = (
    "location_id", "city", "state", "country", "named_country", "location_uncertain",
)
SOURCE_QUERY = """
SELECT JSON_OBJECT(
    'location_id', LOCATION_ID, 'city', CITY, 'state', STATE,
    'country', COUNTRY, 'location_uncertain', LOCATION_UNCERTAIN
)
FROM LOCATIONS
ORDER BY LOCATION_ID;
"""


def plan_changes(rows: list[dict]) -> list[dict]:
    # Plans both ways, so a place that no longer conflicts is cleared and a
    # second run finds nothing to change.
    changes = []
    for row in rows:
        named = location_conflicts(row["city"], row["country"])
        if (named is not None) != bool(row["location_uncertain"]):
            changes.append({**row, "named_country": named, "location_uncertain": named is not None})
    return changes


def build_migration_sql(changes: list[dict]) -> str:
    statements = [
        "CREATE TEMPORARY TABLE TMP_LOCATION_FLAGS ("
        "LOCATION_ID INT PRIMARY KEY, CITY VARCHAR(255), COUNTRY VARCHAR(255), "
        "LOCATION_UNCERTAIN BOOLEAN NOT NULL) "
        "ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;",
        "START TRANSACTION;",
    ]
    for start in range(0, len(changes), 250):
        values = []
        for change in changes[start:start + 250]:
            fields = (
                change["location_id"], change["city"], change["country"],
                int(change["location_uncertain"]),
            )
            values.append("(" + ",".join(sql_value(value) for value in fields) + ")")
        statements.append("INSERT INTO TMP_LOCATION_FLAGS VALUES\n" + ",\n".join(values) + ";")
    statements.extend([
        # Skips places whose city or country changed since the plan was made.
        "UPDATE LOCATIONS L JOIN TMP_LOCATION_FLAGS T ON T.LOCATION_ID = L.LOCATION_ID "
        "SET L.LOCATION_UNCERTAIN = T.LOCATION_UNCERTAIN "
        "WHERE BINARY L.CITY = BINARY T.CITY "
        "AND BINARY L.COUNTRY <=> BINARY T.COUNTRY;",
        "SELECT ROW_COUNT() AS updated_locations;",
        "COMMIT;",
        "DROP TEMPORARY TABLE TMP_LOCATION_FLAGS;",
        "SELECT COUNT(*) AS uncertain_locations FROM LOCATIONS WHERE LOCATION_UNCERTAIN;",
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
            raise RuntimeError(result.stderr.strip() or "Could not read locations")
        changes = plan_changes([json.loads(line) for line in result.stdout.splitlines() if line])
        with args.output.open("x", encoding="utf-8", newline="\n") as destination:
            destination.write(build_migration_sql(changes))
        with report.open("x", encoding="utf-8", newline="") as destination:
            writer = csv.DictWriter(destination, fieldnames=AUDIT_COLUMNS)
            writer.writeheader()
            writer.writerows(changes)
        flagged = sum(change["location_uncertain"] for change in changes)
        print(f"Planned updates: {len(changes)}; flagged: {flagged}; cleared: {len(changes) - flagged}")
        print(f"Review {args.output} and {report}; no database rows have been changed.")
        return 0
    except (OSError, ValueError, RuntimeError) as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
