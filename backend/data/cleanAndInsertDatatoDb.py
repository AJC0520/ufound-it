#!/usr/bin/env python3
"""Verify, clean, and import the UFO sightings CSV using Python and mysql CLI."""

from __future__ import annotations

import argparse
import csv
import html
import re
import subprocess
import sys
import unicodedata
from collections import Counter
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path

from country_lookup import enrich_location, location_conflicts


SOURCE_COLUMNS = (
    "datetime",
    "city",
    "state",
    "country",
    "shape",
    "duration (seconds)",
    "duration (hours/min)",
    "comments",
    "date posted",
    "latitude",
    "longitude",
)
CLEAN_COLUMNS = (
    "sighting_datetime",
    "city",
    "state",
    "country",
    "shape",
    "duration_seconds",
    "duration_hours_min",
    "comments",
    "date_posted",
    "latitude",
    "longitude",
)
INTEGER_MAX = 2_147_483_647
EXPLICIT_DURATION = re.compile(
    r"\s*(?:about|approximately|approx\.?|~)?\s*"
    r"(\d+(?:\.\d+)?)\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)"
    r"\s*[.?+]*\s*",
    re.IGNORECASE,
)
CONTROL_CHARACTERS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


@dataclass(frozen=True)
class Sighting:
    sighting_datetime: str
    city: str
    state: str | None
    country: str | None
    shape: str
    duration_seconds: int
    duration_hours_min: int
    comments: str
    date_posted: str
    latitude: str | None
    longitude: str | None
    # Not in the cleaned CSV: worked out again from city and country on insert.
    location_uncertain: bool = False

    def csv_values(self) -> tuple[str, ...]:
        return tuple(
            "" if value is None else str(value)
            for value in (
                self.sighting_datetime,
                self.city,
                self.state,
                self.country,
                self.shape,
                self.duration_seconds,
                self.duration_hours_min,
                self.comments,
                self.date_posted,
                self.latitude,
                self.longitude,
            )
        )


def normalize_text(value: str) -> str:
    value = unicodedata.normalize("NFC", html.unescape(value))
    value = CONTROL_CHARACTERS.sub("", value)
    return re.sub(r"\s+", " ", value).strip()


def normalize_label(value: str) -> str:
    return normalize_text(value).casefold()


def parse_datetime(value: str, pattern: str, field: str) -> str:
    try:
        parsed = datetime.strptime(value.strip(), pattern)
    except ValueError as error:
        raise ValueError(f"{field}: invalid date/time {value!r}") from error
    return parsed.strftime(pattern)


def parse_duration_text(value: str) -> Decimal | None:
    match = EXPLICIT_DURATION.fullmatch(value)
    if match is None:
        return None

    amount = Decimal(match.group(1))
    unit = match.group(2).casefold()
    if unit.startswith("h"):
        return amount * 3600
    if unit.startswith("m"):
        return amount * 60
    return amount


def parse_coordinate(value: str, maximum: Decimal, field: str) -> str:
    try:
        coordinate = Decimal(value.strip())
    except InvalidOperation as error:
        raise ValueError(f"{field}: not a valid number {value!r}") from error
    if not coordinate.is_finite() or abs(coordinate) > maximum:
        raise ValueError(f"{field}: outside valid range {value!r}")
    rounded = coordinate.quantize(Decimal("0.000001"), rounding=ROUND_HALF_UP)
    return format(rounded, "f")


def clean_source_row(
    row: list[str], source_row: int
) -> tuple[Sighting | None, list[dict[str, str]]]:
    issues: list[dict[str, str]] = []

    def add(severity: str, field: str, message: str) -> None:
        issues.append(
            {
                "source_row": str(source_row),
                "severity": severity,
                "field": field,
                "message": message,
            }
        )

    if len(row) != len(SOURCE_COLUMNS):
        add("error", "row", f"Expected 11 fields; found {len(row)}")
        return None, issues

    values = [normalize_text(value) for value in row]
    try:
        sighting_datetime = parse_datetime(values[0], "%Y-%m-%d %H:%M:%S", "datetime")
    except ValueError as error:
        add("error", "datetime", str(error))
        sighting_datetime = ""

    try:
        date_posted = parse_datetime(values[8], "%Y-%m-%d", "date posted")
    except ValueError as error:
        add("error", "date posted", str(error))
        date_posted = ""

    city = normalize_label(values[1])
    state = normalize_label(values[2]) or None
    country = normalize_label(values[3]) or None
    shape = normalize_label(values[4])
    comments = normalize_text(values[7])

    if not city:
        add("error", "city", "City is required")
    for field, value, maximum in (
        ("city", city, 255),
        ("state", state, 255),
        ("country", country, 255),
        ("shape", shape, 100),
    ):
        if len(value or "") > maximum:
            add("error", field, f"Exceeds the database limit of {maximum} characters")
    if len(comments.encode("utf-8")) > 65_535:
        add("error", "comments", "Exceeds the MySQL TEXT limit")

    for field, value in (
        ("state", state),
        ("shape", shape),
        ("comments", comments),
    ):
        if not value:
            add("warning", field, "Missing value; it will be stored as NULL")

    seconds_text = values[5]
    try:
        seconds_decimal = Decimal(seconds_text)
        if not seconds_decimal.is_finite() or seconds_decimal < 0:
            raise InvalidOperation
    except (InvalidOperation, ValueError):
        seconds_decimal = parse_duration_text(values[6])
        if seconds_decimal is None or not seconds_decimal.is_finite() or seconds_decimal < 0:
            add("error", "duration (seconds)", "Cannot derive a non-negative duration")
            seconds_decimal = Decimal(0)
        else:
            add(
                "warning",
                "duration (seconds)",
                "Derived from explicit duration text because seconds were invalid",
            )

    seconds_rounded = int(seconds_decimal.to_integral_value(rounding=ROUND_HALF_UP))
    if seconds_rounded > INTEGER_MAX:
        add("error", "duration (seconds)", "Exceeds the MySQL INT maximum")
    elif seconds_decimal != seconds_rounded:
        add("warning", "duration (seconds)", "Fractional seconds rounded to the nearest second")
    duration_minutes = int(
        (Decimal(seconds_rounded) / 60).to_integral_value(rounding=ROUND_HALF_UP)
    )

    latitude: str | None = None
    longitude: str | None = None
    if bool(values[9]) != bool(values[10]):
        add("warning", "coordinates", "Only one coordinate is present; both will be stored as NULL")
    elif values[9] and values[10]:
        try:
            latitude = parse_coordinate(values[9], Decimal(90), "latitude")
            longitude = parse_coordinate(values[10], Decimal(180), "longitude")
        except ValueError as error:
            add("error", "coordinates", str(error))
            latitude = None
            longitude = None
    else:
        add("warning", "coordinates", "Coordinates are missing")

    if any(issue["severity"] == "error" for issue in issues):
        return None, issues

    city, country, estimated = enrich_location(city, country, latitude, longitude)
    if estimated:
        add("warning", "country", f"Outside country polygons; nearest-border estimate: {country}")
    elif not country:
        add("warning", "country", "Missing country and coordinates; stored as NULL")
    if named := location_conflicts(city, country):
        add("warning", "country", f"City names {named} but the country is {country}; flagged as uncertain")

    return (
        Sighting(
            sighting_datetime=sighting_datetime,
            city=city,
            state=state,
            country=country,
            shape=shape,
            duration_seconds=seconds_rounded,
            duration_hours_min=duration_minutes,
            comments=comments,
            date_posted=date_posted,
            latitude=latitude,
            longitude=longitude,
        ),
        issues,
    )


def read_source(path: Path) -> tuple[list[Sighting], list[dict[str, str]], list[dict[str, str]]]:
    accepted: list[Sighting] = []
    rejected: list[dict[str, str]] = []
    issues: list[dict[str, str]] = []

    with path.open("r", encoding="utf-8-sig", newline="") as source:
        reader = csv.reader(source, strict=True)
        try:
            header = next(reader)
        except StopIteration as error:
            raise ValueError("The source CSV is empty") from error
        if tuple(normalize_label(value) for value in header) != SOURCE_COLUMNS:
            raise ValueError(f"Unexpected CSV header: {header!r}")

        for source_row, row in enumerate(reader, start=2):
            try:
                sighting, row_issues = clean_source_row(row, source_row)
            except csv.Error as error:
                raise ValueError(f"CSV parsing failed near source row {source_row}: {error}") from error
            issues.extend(row_issues)
            if sighting is None:
                rejected.append(
                    {
                        "source_row": str(source_row),
                        "reason": "; ".join(
                            issue["message"]
                            for issue in row_issues
                            if issue["severity"] == "error"
                        ),
                        "raw_fields": repr(row),
                    }
                )
            else:
                accepted.append(sighting)

    return accepted, rejected, issues


def print_report(
    total: int, accepted: int, rejected: int, issues: list[dict[str, str]]
) -> None:
    counts = Counter((issue["severity"], issue["field"]) for issue in issues)
    print(f"Rows: {total}; valid: {accepted}; rejected: {rejected}")
    print(f"Warnings: {sum(count for (severity, _), count in counts.items() if severity == 'warning')}")
    if counts:
        print("Issues by severity and field:")
        for (severity, field), count in sorted(counts.items()):
            print(f"  {severity}: {field}: {count}")
    errors = [issue for issue in issues if issue["severity"] == "error"]
    if errors:
        print("First rejected-row issues:")
        for issue in errors[:10]:
            print(
                f"  row {issue['source_row']} [{issue['field']}]: {issue['message']}"
            )


def write_csv(path: Path, header: tuple[str, ...], rows: list[tuple[str, ...]]) -> None:
    with path.open("w", encoding="utf-8", newline="") as destination:
        writer = csv.writer(destination)
        writer.writerow(header)
        writer.writerows(rows)


def command_verify(source_path: Path) -> int:
    accepted, rejected, issues = read_source(source_path)
    print_report(len(accepted) + len(rejected), len(accepted), len(rejected), issues)
    return 1 if rejected else 0


def command_clean(source_path: Path, output_dir: Path) -> int:
    accepted, rejected, issues = read_source(source_path)
    output_dir.mkdir(parents=True, exist_ok=True)
    clean_path = output_dir / "ufo_sightings_clean.csv"
    rejected_path = output_dir / "ufo_sightings_rejected.csv"
    issues_path = output_dir / "ufo_sightings_issues.csv"

    write_csv(clean_path, CLEAN_COLUMNS, [sighting.csv_values() for sighting in accepted])
    write_csv(
        rejected_path,
        ("source_row", "reason", "raw_fields"),
        [tuple(row[column] for column in ("source_row", "reason", "raw_fields")) for row in rejected],
    )
    with issues_path.open("w", encoding="utf-8", newline="") as destination:
        writer = csv.DictWriter(
            destination, fieldnames=("source_row", "severity", "field", "message")
        )
        writer.writeheader()
        writer.writerows(issues)

    print_report(len(accepted) + len(rejected), len(accepted), len(rejected), issues)
    print(f"Cleaned rows: {clean_path}")
    print(f"Rejected rows: {rejected_path}")
    print(f"Issue report: {issues_path}")
    return 0


def parse_clean_row(row: list[str], source_row: int) -> Sighting:
    if len(row) != len(CLEAN_COLUMNS):
        raise ValueError(f"row {source_row}: expected 11 fields, found {len(row)}")

    values = [normalize_text(value) for value in row]
    sighting_datetime = parse_datetime(
        values[0], "%Y-%m-%d %H:%M:%S", f"row {source_row} datetime"
    )
    date_posted = parse_datetime(values[8], "%Y-%m-%d", f"row {source_row} date_posted")
    city = normalize_label(values[1])
    state = normalize_label(values[2]) or None
    country = normalize_label(values[3]) or None
    shape = normalize_label(values[4])
    comments = normalize_text(values[7])
    if not city or len(city) > 255 or len(shape) > 100:
        raise ValueError(f"row {source_row}: invalid city or shape length")
    if len(state or "") > 255 or len(country or "") > 255:
        raise ValueError(f"row {source_row}: state or country exceeds 255 characters")
    try:
        seconds = int(values[5])
        minutes = int(values[6])
    except ValueError as error:
        raise ValueError(f"row {source_row}: duration fields must be integers") from error
    if not (0 <= seconds <= INTEGER_MAX and 0 <= minutes <= INTEGER_MAX):
        raise ValueError(f"row {source_row}: duration is outside the MySQL INT range")

    latitude = longitude = None
    if bool(values[9]) != bool(values[10]):
        raise ValueError(f"row {source_row}: coordinates must both be present or both be blank")
    if values[9] and values[10]:
        latitude = parse_coordinate(values[9], Decimal(90), f"row {source_row} latitude")
        longitude = parse_coordinate(values[10], Decimal(180), f"row {source_row} longitude")
    if len(comments.encode("utf-8")) > 65_535:
        raise ValueError(f"row {source_row}: comments exceed the MySQL TEXT limit")

    city, country, estimated = enrich_location(city, country, latitude, longitude)
    if estimated:
        print(f"Warning: row {source_row}: nearest-border country estimate: {country}", file=sys.stderr)

    return Sighting(
        sighting_datetime,
        city,
        state,
        country,
        shape,
        seconds,
        minutes,
        comments,
        date_posted,
        latitude,
        longitude,
        location_conflicts(city, country) is not None,
    )


def read_clean(path: Path) -> list[Sighting]:
    sightings: list[Sighting] = []
    with path.open("r", encoding="utf-8-sig", newline="") as source:
        reader = csv.reader(source, strict=True)
        try:
            header = next(reader)
        except StopIteration as error:
            raise ValueError("The cleaned CSV is empty") from error
        if tuple(header) != CLEAN_COLUMNS:
            raise ValueError(f"Unexpected cleaned CSV header: {header!r}")
        for row_number, row in enumerate(reader, start=2):
            sightings.append(parse_clean_row(row, row_number))
    return sightings


def sql_text(value: str | None) -> str:
    if value is None:
        return "NULL"
    return f"CONVERT(X'{value.encode('utf-8').hex()}' USING utf8mb4)"


def sql_value(value: str | int | None) -> str:
    if value is None:
        return "NULL"
    if isinstance(value, int):
        return str(value)
    return sql_text(value)


def sighting_sql_values(sighting: Sighting) -> str:
    date_posted = f"{sighting.date_posted} 00:00:00"
    return "(" + ",".join(
        (
            sql_text(sighting.city),
            sql_value(sighting.state),
            sql_value(sighting.country),
            sql_text(sighting.shape) if sighting.shape else "NULL",
            sql_text(sighting.sighting_datetime),
            str(sighting.duration_seconds),
            str(sighting.duration_hours_min),
            sql_text(sighting.comments) if sighting.comments else "NULL",
            sql_text(date_posted),
            sql_value(sighting.latitude),
            sql_value(sighting.longitude),
            "TRUE" if sighting.location_uncertain else "FALSE",
        )
    ) + ")"


def build_import_sql(sightings: list[Sighting]) -> str:
    statements = [
        "CREATE TEMPORARY TABLE TMP_UFO_IMPORT ("
        "CITY VARCHAR(255) NOT NULL, STATE VARCHAR(255) NULL, "
        "COUNTRY VARCHAR(255) NULL, SHAPE VARCHAR(100) NULL, "
        "SIGHTING_DATETIME DATETIME NOT NULL, DURATION_SECONDS INT NOT NULL, "
        "DURATION_HOURS_MIN INT NOT NULL, COMMENTS TEXT NULL, "
        "DATE_POSTED DATETIME NULL, LATITUDE DECIMAL(9,6) NULL, "
        "LONGITUDE DECIMAL(9,6) NULL, LOCATION_UNCERTAIN BOOLEAN NOT NULL) "
        "ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;",
        "START TRANSACTION;",
    ]

    columns = (
        "CITY, STATE, COUNTRY, SHAPE, SIGHTING_DATETIME, DURATION_SECONDS, "
        "DURATION_HOURS_MIN, COMMENTS, DATE_POSTED, LATITUDE, LONGITUDE, "
        "LOCATION_UNCERTAIN"
    )
    for start in range(0, len(sightings), 250):
        batch = sightings[start : start + 250]
        values = ",\n".join(sighting_sql_values(sighting) for sighting in batch)
        statements.append(f"INSERT INTO TMP_UFO_IMPORT ({columns}) VALUES\n{values};")

    statements.extend(
        (
            # The flag follows from city and country, so it is the same for
            # every row of a place and DISTINCT still gives one row each.
            "INSERT INTO LOCATIONS (CITY, STATE, COUNTRY, LOCATION_UNCERTAIN) "
            "SELECT DISTINCT I.CITY, I.STATE, I.COUNTRY, I.LOCATION_UNCERTAIN "
            "FROM TMP_UFO_IMPORT I "
            "WHERE NOT EXISTS (SELECT 1 FROM LOCATIONS L "
            "WHERE L.CITY = I.CITY AND L.STATE <=> I.STATE AND L.COUNTRY <=> I.COUNTRY);",
            "INSERT INTO SHAPES (NAME) "
            "SELECT DISTINCT I.SHAPE FROM TMP_UFO_IMPORT I "
            "WHERE I.SHAPE IS NOT NULL AND NOT EXISTS "
            "(SELECT 1 FROM SHAPES S WHERE S.NAME = I.SHAPE);",
            "INSERT INTO UFO_SIGHTINGS (SIGHTING_DATETIME, LOCATION_ID, SHAPE_ID, "
            "DURATION_SECONDS, DURATION_HOURS_MIN, COMMENTS, DATE_POSTED, LATITUDE, LONGITUDE) "
            "SELECT I.SIGHTING_DATETIME, L.LOCATION_ID, S.SHAPE_ID, I.DURATION_SECONDS, "
            "I.DURATION_HOURS_MIN, I.COMMENTS, I.DATE_POSTED, I.LATITUDE, I.LONGITUDE "
            "FROM TMP_UFO_IMPORT I "
            "LEFT JOIN LOCATIONS L ON L.CITY = I.CITY "
            "AND L.STATE <=> I.STATE AND L.COUNTRY <=> I.COUNTRY "
            "LEFT JOIN SHAPES S ON S.NAME = I.SHAPE;",
            "SELECT ROW_COUNT();",
            "DROP TEMPORARY TABLE TMP_UFO_IMPORT;",
            "COMMIT;",
        )
    )
    return "\n".join(statements) + "\n"


def run_mysql(
    database: str, mysql_config: Path, sql: str | None = None
) -> subprocess.CompletedProcess[str]:
    command = [
        "mysql",
        f"--defaults-extra-file={mysql_config}",
        "--default-character-set=utf8mb4",
        "--batch",
        "--raw",
        "--skip-column-names",
        f"--database={database}",
    ]
    return subprocess.run(command, input=sql, text=True, capture_output=True, check=False)


def command_insert(clean_path: Path, database: str, mysql_config: Path) -> int:
    if not re.fullmatch(r"[A-Za-z0-9_]+", database):
        raise ValueError("Database name may contain only letters, digits, and underscores")
    if not mysql_config.is_file():
        raise RuntimeError(
            f"MySQL client config not found at {mysql_config}; run "
            "backend/db-installation/my-sql-download.sh first or pass --mysql-config"
        )
    sightings = read_clean(clean_path)
    if not sightings:
        raise ValueError("The cleaned file has no valid sightings")

    count_result = run_mysql(
        database, mysql_config, "SELECT COUNT(*) FROM UFO_SIGHTINGS;\n"
    )
    if count_result.returncode != 0:
        raise RuntimeError(count_result.stderr.strip() or "Could not query the target database")
    try:
        existing_count = int(count_result.stdout.strip())
    except ValueError as error:
        raise RuntimeError(f"Unexpected MySQL response: {count_result.stdout!r}") from error
    if existing_count:
        raise RuntimeError(
            f"UFO_SIGHTINGS already contains {existing_count} rows; refusing to duplicate the import"
        )

    result = run_mysql(database, mysql_config, build_import_sql(sightings))
    if result.returncode != 0:
        raise RuntimeError(result.stderr.strip() or "MySQL import failed")
    try:
        inserted = int(result.stdout.strip().splitlines()[-1])
    except (IndexError, ValueError) as error:
        raise RuntimeError(f"Unexpected MySQL import response: {result.stdout!r}") from error
    if inserted != len(sightings):
        raise RuntimeError(
            f"Import row count mismatch: CSV has {len(sightings)} rows, "
            f"but MySQL inserted {inserted}"
        )
    print(f"Inserted {inserted} sightings into {database}.")
    print("Only LOCATIONS, SHAPES, and UFO_SIGHTINGS were modified.")
    return 0


def build_parser() -> argparse.ArgumentParser:
    script_dir = Path(__file__).resolve().parent
    source_default = script_dir / "ufo_sightings_scrubbed.csv"
    clean_default = script_dir / "ufo_sightings_clean.csv"
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)

    verify = commands.add_parser("verify", help="validate the source CSV without writing files")
    verify.add_argument("--input", type=Path, default=source_default)

    clean = commands.add_parser("clean", help="write cleaned, rejected, and issue-report CSVs")
    clean.add_argument("--input", type=Path, default=source_default)
    clean.add_argument("--output-dir", type=Path, default=script_dir)

    insert = commands.add_parser("insert", help="import the cleaned CSV into MySQL")
    insert.add_argument("--input", type=Path, default=clean_default)
    insert.add_argument("--database", default="project_2_db")
    insert.add_argument(
        "--mysql-config",
        type=Path,
        default=Path.home() / ".config" / "project_2" / "mysql.cnf",
        help="MySQL client option file created by the installation script",
    )
    return parser


def main() -> int:
    args = build_parser().parse_args()
    try:
        if args.command == "verify":
            return command_verify(args.input)
        if args.command == "clean":
            return command_clean(args.input, args.output_dir)
        return command_insert(args.input, args.database, args.mysql_config)
    except (OSError, ValueError, RuntimeError, csv.Error) as error:
        print(f"Error: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())