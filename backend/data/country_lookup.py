"""Offline country enrichment using Natural Earth 1:10m borders."""

from __future__ import annotations

import json
import math
import re
from functools import lru_cache
from pathlib import Path

from shapely.geometry import Point, shape
from shapely.strtree import STRtree


BORDERS_PATH = Path(__file__).with_name("ne_10m_admin_0_countries.geojson")
COUNTRY_ALIASES = {
    "gb": {"uk", "uk/england", "uk/wales", "uk/scotland", "uk/northern ireland", "england", "wales", "scotland", "northern ireland"},
    "us": {"usa", "u.s.a.", "united states", "united states of america"},
}


class CountryBorders:
    def __init__(self, path: Path = BORDERS_PATH):
        with path.open(encoding="utf-8") as source:
            features = json.load(source)["features"]
        self.codes: list[str] = []
        self.names: dict[str, set[str]] = {}
        geometries = []
        for feature in features:
            properties = feature["properties"]
            code = properties["ISO_A2_EH"].lower()
            if not re.fullmatch(r"[a-z]{2}", code):
                continue
            self.codes.append(code)
            geometries.append(shape(feature["geometry"]))
            names = self.names.setdefault(code, {code})
            for field in ("NAME_EN", "NAME", "NAME_LONG", "ADMIN", "FORMAL_EN"):
                if properties.get(field):
                    names.add(properties[field].casefold())
            names.update(COUNTRY_ALIASES.get(code, set()))
        if not geometries:
            raise ValueError("Natural Earth borders contain no country polygons")
        self.tree = STRtree(geometries)

    @lru_cache(maxsize=32768)
    def lookup(self, latitude: float, longitude: float) -> tuple[str, bool]:
        if not (math.isfinite(latitude) and math.isfinite(longitude)):
            raise ValueError("Coordinates must be finite")
        if not (-90 <= latitude <= 90 and -180 <= longitude <= 180):
            raise ValueError("Coordinates are outside the valid range")
        point = Point(longitude, latitude)
        matches = self.tree.query(point, predicate="intersects")
        if len(matches):
            return min(self.codes[int(index)] for index in matches), False
        candidates = []
        for offset in (0, -360, 360):
            wrapped = Point(longitude + offset, latitude)
            indexes, distances = self.tree.query_nearest(wrapped, return_distance=True)
            candidates.extend(
                (float(distance), self.codes[int(index)])
                for index, distance in zip(indexes, distances)
            )
        return min(candidates)[1], True

    def clean_city(self, city: str, country: str) -> str:
        names = self.names.get(country, set())
        while match := re.search(r"\s*\(([^()]*)\)\s*$", city):
            note = match.group(1).strip()
            if note.casefold() in names:
                candidate = city[:match.start()].strip()
            else:
                region, separator, suffix = note.rpartition(",")
                if not separator or suffix.strip().casefold() not in names:
                    break
                candidate = city[:match.start()].strip() + f" ({region.strip()})"
            if not candidate:
                break
            city = candidate
        return city


@lru_cache(maxsize=1)
def country_borders() -> CountryBorders:
    return CountryBorders()


def enrich_location(
    city: str, country: str | None, latitude: str | None, longitude: str | None
) -> tuple[str, str | None, bool]:
    estimated = False
    if not country and latitude is not None and longitude is not None:
        country, estimated = country_borders().lookup(float(latitude), float(longitude))
    if country:
        city = country_borders().clean_city(city, country.casefold())
    return city, country, estimated