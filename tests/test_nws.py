import io
import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path
from unittest.mock import Mock, patch
from urllib.error import HTTPError, URLError

from conditions.forecast import ForecastError, calculate_location
from conditions.nws import NWS, parse_grid, parse_interval
from conditions.refresh import load_locations
from conditions.retrieval import JsonClient, MissingResource, TIMEOUT_SECONDS

GRID = "https://api.weather.gov/gridpoints/SLC/108,203"
POINT = {"properties": {"forecastGridData": GRID, "timeZone": "America/Denver"}}
RUN = datetime(2026, 12, 16, 7, tzinfo=timezone.utc)
FIXTURE = Path(__file__).parent / "fixtures" / "daily.json"


class NWSTests(unittest.TestCase):
    def setUp(self):
        self.location = load_locations()[0]
        self.data = json.loads(FIXTURE.read_text())

    def parse(self):
        return parse_grid(self.data, GRID, self.location, RUN)

    def test_only_new_snow_used_even_with_liquid_precipitation(self):
        row = calculate_location(self.location, self.parse(), RUN.date())
        self.assertEqual(row["source"]["provider"], "NWS")
        self.assertEqual(row["daily"][0]["snowfall_inches"], 3)
        self.assertEqual(row["daily"][6]["snowfall_inches"], 0)
        del self.data["properties"]["snowfallAmount"]
        with self.assertRaises(ForecastError):
            self.parse()

    def test_validate_units_identity_and_date(self):
        for field, value in [("gridX", 999), ("updateTime", "2026-01-01"),
                             ("snowfallAmount", {"uom": "wmoUnit:cm", "values": []})]:
            self.setUp()
            self.data["properties"][field] = value
            with self.assertRaises(ForecastError):
                self.parse()

    def test_parse_intervals_including_nulls(self):
        block = parse_interval({"value": None, "validTime": "2026-12-16T11:00:00-07:00/PT1H"})
        self.assertIsNone(block.snow_mm)
        self.assertEqual(block.start.hour, 18)
        self.assertEqual(block.end - block.start, timedelta(hours=1))
        record = {"validTime": "2026-12-16T06:00:00Z/PT6H", "value": 25.4}
        for invalid in [True, -1, "1.0", float("nan"), float("inf")]:
            with self.assertRaises(ForecastError):
                parse_interval({**record, "value": invalid})
        for invalid in ["", "2026-12-16T00:00/PT6H", "2026-12-16T00:00Z/PT0H",
                        "2026-12-16T00:00Z/P2M", "2026-12-16T00:00Z/PT12H"]:
            with self.assertRaises(ForecastError):
                parse_interval({**record, "validTime": invalid})

    def test_points_mapping_is_cached_but_expires_and_tracks_coordinates(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "points.json"
            http = Mock()
            http.get.side_effect = [POINT, self.data, self.data, POINT, POINT]
            NWS(path, http).fetch(self.location)
            other = NWS(path, http)
            other.fetch(self.location)
            self.assertEqual(http.get.call_count, 3)
            self.assertEqual(http.get.call_args_list[0].args[0], "https://api.weather.gov/points/41.379,-111.781")
            self.assertEqual(http.get.call_args_list[2].args[0], GRID)
            other.points[self.location["id"]]["checked_at"] = "2000-01-01T00:00:00Z"
            other.resolve(self.location)
            other.resolve({**self.location, "lat": 41.38})
            self.assertEqual(http.get.call_count, 5)

    def test_stale_mapping_remapped_once(self):
        http = Mock()
        http.get.side_effect = [POINT, MissingResource(), POINT, self.data]
        NWS(client=http).fetch(self.location)
        self.assertEqual(http.get.call_count, 4)

    def test_untrusted_grid_link_and_wrong_timezone(self):
        for change in [{"forecastGridData": "https://example.org/gridpoints/SLC/108,203"},
                       {"timeZone": "America/New_York"}]:
            http = Mock()
            http.get.return_value = {"properties": {**POINT["properties"], **change}}
            with self.assertRaises(ForecastError):
                NWS(client=http).fetch(self.location)
            self.assertEqual(http.get.call_count, 1)

    @patch("conditions.retrieval.time.sleep")
    @patch("conditions.retrieval.urlopen")
    def test_identification_and_rate_limit(self, open_url, sleep):
        open_url.side_effect = [HTTPError(GRID, 429, "", {"Retry-After": "9"}, None),
                                io.BytesIO(FIXTURE.read_bytes())]
        self.assertEqual(JsonClient().get(GRID), self.data)
        sleep.assert_any_call(9)
        request = open_url.call_args.args[0]
        self.assertIn("conditions-set.com", request.get_header("User-agent"))
        self.assertEqual(request.get_header("Accept"), "application/geo+json")
        self.assertEqual(open_url.call_args.kwargs["timeout"], TIMEOUT_SECONDS)

    @patch("conditions.retrieval.time.sleep")
    @patch("conditions.retrieval.urlopen")
    def test_retry_bounds(self, open_url, sleep):
        open_url.side_effect = URLError("network")
        with self.assertRaises(ForecastError):
            JsonClient().get(GRID)
        self.assertEqual(open_url.call_count, 3)
        sleep.assert_any_call(60)
        open_url.reset_mock()
        open_url.side_effect = HTTPError(GRID, 403, "", {}, None)
        with self.assertRaises(ForecastError):
            JsonClient().get(GRID)
        self.assertEqual(open_url.call_count, 1)
