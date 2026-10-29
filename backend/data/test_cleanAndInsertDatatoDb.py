import csv
import io
import json
import runpy
import sys
import tempfile
import unittest
from contextlib import redirect_stderr
from pathlib import Path
from unittest.mock import Mock, patch

from cleanAndInsertDatatoDb import clean_source_row, parse_clean_row, read_source
from country_lookup import CountryBorders, country_borders, enrich_location


class CountryEnrichmentTests(unittest.TestCase):
    def test_gisborne_gets_country_from_coordinates(self):
        row = [
            "1982-10-10 07:00:00", "gisborne (new zealand)", "", "",
            "disk", "120", "2min", "A disk", "2002-01-11",
            "-38.662334", "178.017649",
        ]
        sighting, issues = clean_source_row(row, 2)
        self.assertIsNotNone(sighting, issues)
        self.assertEqual(sighting.country, "nz")
        self.assertEqual(sighting.city, "gisborne")

    def test_existing_codes_are_not_overwritten(self):
        self.assertEqual(
            enrich_location("gisborne (new zealand)", "us", "-38.662334", "178.017649"),
            ("gisborne (new zealand)", "us", False),
        )

    def test_country_suffixes_leave_local_notes_intact(self):
        for city, code, expected in (
            ("sydney (nsw, australia)", "au", "sydney (nsw)"),
            ("chester (uk/england)", "gb", "chester"),
            ("toronto (greater toronto area) (canada)", "ca", "toronto (greater toronto area)"),
            ("berlin (germany)", "de", "berlin"),
            ("gisborne (new zealand)", "NZ", "gisborne"),
            ("london (near airport)", "gb", "london (near airport)"),
            ("(new zealand)", "nz", "(new zealand)"),
        ):
            with self.subTest(city=city):
                self.assertEqual(enrich_location(city, code, None, None)[0], expected)

    def test_missing_coordinates_remain_unresolved(self):
        self.assertEqual(
            enrich_location("gisborne (new zealand)", None, None, None),
            ("gisborne (new zealand)", None, False),
        )

    def test_real_border_codes(self):
        for latitude, longitude, country in (
            (-38.662334, 178.017649, "nz"),
            (59.9139, 10.7522, "no"),
            (48.8566, 2.3522, "fr"),
            (35.6762, 139.6503, "jp"),
            (40.7128, -74.0060, "us"),
        ):
            with self.subTest(country=country):
                self.assertEqual(country_borders().lookup(latitude, longitude), (country, False))

    def test_invalid_coordinates_are_not_guessed(self):
        for latitude, longitude in ((91, 0), (0, 181), (float("nan"), 0)):
            with self.subTest(latitude=latitude, longitude=longitude):
                with self.assertRaises(ValueError):
                    country_borders().lookup(latitude, longitude)

    def test_old_cleaned_files_are_also_enriched(self):
        sighting = parse_clean_row([
            "1982-10-10 07:00:00", "gisborne (new zealand)", "", "",
            "disk", "120", "2", "A disk", "2002-01-11", "-38.662334", "178.017649",
        ], 2)
        self.assertEqual((sighting.city, sighting.country), ("gisborne", "nz"))

    def test_estimates_warn_without_rejecting_the_sighting(self):
        sighting, issues = clean_source_row([
            "1982-10-10 07:00:00", "at sea", "", "", "disk", "120", "2min",
            "A disk", "2002-01-11", "0", "-140",
        ], 2)
        self.assertIsNotNone(sighting, issues)
        self.assertRegex(sighting.country, r"^[a-z]{2}$")
        self.assertTrue(any("nearest-border estimate" in issue["message"] for issue in issues))

    def test_polygon_holes_boundaries_and_dateline(self):
        features = [
            {"type": "Feature", "properties": {"ISO_A2_EH": "NZ", "NAME_EN": "New Zealand"},
             "geometry": {"type": "Polygon", "coordinates": [
                 [[170, -10], [179.9, -10], [179.9, 10], [170, 10], [170, -10]],
                 [[172, -2], [174, -2], [174, 2], [172, 2], [172, -2]],
             ]}},
            {"type": "Feature", "properties": {"ISO_A2_EH": "CA", "NAME_EN": "Canada"},
             "geometry": {"type": "Polygon", "coordinates": [
                 [[-160, -10], [-150, -10], [-150, 10], [-160, 10], [-160, -10]],
             ]}},
        ]
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "borders.geojson"
            path.write_text(json.dumps({"features": features}), encoding="utf-8")
            borders = CountryBorders(path)
            self.assertEqual(borders.lookup(5, 170), ("nz", False))
            self.assertEqual(borders.lookup(0, 173), ("nz", True))
            self.assertEqual(borders.lookup(0, -179.9), ("nz", True))


class MigrationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.migration = runpy.run_path(str(
            Path(__file__).resolve().parents[1] / "db-design/migrations/002-fill-countries.py"
        ))

    def row(self, sighting_id=1, **overrides):
        return {
            "sighting_id": sighting_id, "location_id": 7,
            "old_city": "gisborne (new zealand)", "state": None,
            "old_country": None, "latitude": -38.662334, "longitude": 178.017649,
            **overrides,
        }

    def test_backfill_splits_shared_locations_per_sighting_and_is_repeatable(self):
        changes = self.migration["plan_changes"]([
            self.row(), self.row(2, latitude=48.8566, longitude=2.3522),
        ])
        self.assertEqual([row["country"] for row in changes], ["nz", "fr"])
        self.assertEqual(changes[0]["city"], "gisborne")
        self.assertEqual(changes[1]["city"], "gisborne (new zealand)")
        applied = [{**row, "old_city": row["city"], "old_country": row["country"]} for row in changes]
        self.assertEqual(self.migration["plan_changes"](applied), [])

    def test_existing_country_city_notes_are_cleaned(self):
        changes = self.migration["plan_changes"]([self.row(old_country="nz")])
        self.assertEqual((changes[0]["city"], changes[0]["country"]), ("gisborne", "nz"))

    def test_generation_refuses_to_overwrite_audit_or_sql(self):
        main = self.migration["main"]
        for suffix in (".sql", ".csv", ".txt"):
            with self.subTest(suffix=suffix), tempfile.TemporaryDirectory() as directory:
                output = Path(directory) / "migration.sql"
                existing = output.with_suffix(suffix)
                existing.write_text("keep this", encoding="utf-8")
                if suffix == ".txt":
                    output = existing
                query = Mock()
                with patch.object(sys, "argv", ["migration", "--output", str(output)]), \
                     patch.dict(main.__globals__, {"run_mysql": query}), \
                     redirect_stderr(io.StringIO()):
                    self.assertEqual(main(), 1)
                query.assert_not_called()
                self.assertEqual(existing.read_text(encoding="utf-8"), "keep this")

    def test_sql_preserves_sighting_ids_and_concurrent_changes(self):
        changes = self.migration["plan_changes"]([self.row()])
        sql = self.migration["build_migration_sql"](changes)
        self.assertIn("START TRANSACTION;", sql)
        self.assertIn("COMMIT;", sql)
        self.assertIn("SET S.LOCATION_ID =", sql)
        self.assertIn("S.LOCATION_ID <=> T.OLD_LOCATION_ID", sql)
        self.assertIn("S.LATITUDE <=> T.LATITUDE", sql)
        self.assertIn("S.LONGITUDE <=> T.LONGITUDE", sql)
        self.assertIn("BINARY COALESCE(OLD.CITY, '') = BINARY T.OLD_CITY", sql)
        self.assertNotIn("DELETE FROM", sql)
        self.assertNotIn("UPDATE LOCATIONS", sql)
        self.assertNotIn("FAVORITES", sql)
        self.assertNotIn("USERS", sql)


class DatasetCoverageTests(unittest.TestCase):
    def test_every_accepted_sighting_with_coordinates_has_a_country(self):
        source = Path(__file__).with_name("ufo_sightings_scrubbed.csv")
        with source.open(encoding="utf-8-sig", newline="") as handle:
            original = list(csv.DictReader(handle))
        sightings, rejected, issues = read_source(source)
        self.assertEqual(len(sightings) + len(rejected), len(original))
        self.assertGreater(len(sightings), 80000)
        self.assertTrue(any(not row["country"] for row in original))
        for sighting in sightings:
            if sighting.latitude is not None and sighting.longitude is not None:
                self.assertRegex(sighting.country or "", r"^[a-z]{2}$")
        self.assertTrue(any(row.city == "gisborne" and row.country == "nz" for row in sightings))
        print(f"Dataset: {len(sightings)} accepted; {len(rejected)} rejected; "
              f"{len({row.country for row in sightings})} countries; "
              f"{sum('nearest-border estimate' in issue['message'] for issue in issues)} estimates")


if __name__ == "__main__":
    unittest.main()