import json
import tempfile
import unittest
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from unittest.mock import patch

from conditions.forecast import (
    ForecastError, SnowInterval, SourceForecast, TIMEZONE, build_dataset, calculate_location, day_start,
)
from conditions.refresh import load_locations, refresh, write_dataset
from scripts.preview import example_dataset

RUN = datetime(2026, 12, 30, 1, tzinfo=timezone.utc)
TODAY = RUN.astimezone(TIMEZONE).date()
START = day_start(TODAY)
HOUR = timedelta(hours=1)


def block(hour, mm, hours=6):
    return SnowInterval(START + hour * HOUR, START + (hour + hours) * HOUR,
                        None if mm is None else Decimal(str(mm)))


def sample():
    intervals = [block(i * 6, 0) for i in range(28)]
    return SourceForecast("Test", None, RUN - HOUR, RUN, intervals)


class ForecastTests(unittest.TestCase):
    def setUp(self):
        self.locations = load_locations()
        self.location = self.locations[0]
        self.forecast = sample()

    def days(self):
        return calculate_location(self.location, self.forecast, TODAY)["daily"]

    def test_version3_contract(self):
        data = build_dataset(self.locations, lambda _: sample(), RUN)
        self.assertEqual(data["schema_version"], 3)
        self.assertEqual(data["evaluation_start"], "2026-12-29")
        self.assertEqual(data["evaluation_end"], "2027-01-04")
        self.assertEqual(len(data["locations"]), 12)
        self.assertEqual([x["id"] for x in data["locations"]], [x["id"] for x in self.locations])
        for row in data["locations"]:
            self.assertEqual(len(row["daily"]), 7)
            self.assertFalse({"storm_start", "signal", "bluebird_date", "lat", "lon"} & row.keys())
            self.assertEqual(row["source"]["provider"], "Test")
            self.assertEqual(row["source"]["forecast_updated"], (RUN - HOUR).isoformat())
            self.assertEqual(row["source"]["retrieved_at"], RUN.isoformat())
            self.assertTrue(all(day["coverage"] == "complete" for day in row["daily"]))

    def test_profiles_and_fictional_data(self):
        result = example_dataset("compare", RUN)
        self.assertTrue(result["example"])
        local = {row["id"] for row in result["locations"] if row["snowfall_thresholds"] == [2, 6]}
        self.assertEqual(local, {"ski-santa-fe", "ski-apache", "la-sal-mountains"})
        self.assertEqual([day["snowfall_inches"] for day in result["locations"][0]["daily"]],
                         [0, 0.05, 1, 2, 6, 12, 0])

    def test_sums_each_amount_once_before_conversion(self):
        for i, value in enumerate([25.4, 12.7, 0, 12.7, 1.27, 0, 0, 0, 152.4, 152.4]):
            self.forecast.intervals[i] = block(i * 6, value)
        self.forecast.intervals.extend([block(-6, 300), block(168, 300)])
        self.forecast.intervals.reverse()
        self.assertEqual([day["snowfall_inches"] for day in self.days()], [2, 0.05, 12, 0, 0, 0, 0])

    def test_partial_first_and_last_days(self):
        self.forecast.intervals.pop(0)
        self.forecast.intervals[0] = block(6, 25.4)
        self.forecast.intervals.pop()
        days = self.days()
        self.assertEqual(days[0]["coverage"], "partial")
        self.assertEqual(days[0]["snowfall_inches"], 1)
        self.assertEqual(days[0]["period_start"], "2026-12-29T05:00:00-07:00")
        self.assertEqual(days[0]["period_end"], "2026-12-29T23:00:00-07:00")
        self.assertEqual(days[-1]["coverage"], "partial")
        self.assertEqual(days[-1]["snowfall_inches"], 0)

    def test_null_and_interior_gap_are_not_zero(self):
        self.forecast.intervals[1] = block(6, None)
        del self.forecast.intervals[4:8]
        days = self.days()
        for day in days[:2]:
            self.assertEqual(day["coverage"], "unavailable")
            self.assertIsNone(day["snowfall_inches"])
            self.assertIsNone(day["period_start"])
        self.assertEqual(days[2]["snowfall_inches"], 0)

    def test_merged_zero_can_cross_a_boundary_but_positive_amount_is_not_split(self):
        self.forecast.intervals[3:5] = [block(18, 0, 12)]
        self.assertEqual(self.days()[0]["coverage"], "complete")
        self.forecast.intervals[3] = block(18, 10, 12)
        self.assertTrue(all(day["coverage"] == "unavailable" for day in self.days()[:2]))

    def test_bad_intervals_and_unusable_forecasts_fail(self):
        for bad in [block(0, -1), block(0, "NaN"), block(0, "Infinity"), block(1, 0),
                    block(6, 0), block(0, 0, 0), replace(block(0, 1), start=START.replace(tzinfo=None))]:
            self.forecast.intervals[0] = bad
            with self.subTest(bad=bad), self.assertRaises(ForecastError):
                self.days()
        self.forecast.intervals.clear()
        with self.assertRaises(ForecastError):
            self.days()

    def test_timezone_and_dst_keep_whole_intervals(self):
        for date in [datetime(2026, 3, 8), datetime(2026, 11, 1)]:
            start = day_start(date.date())
            intervals = [SnowInterval(start + i * 6 * HOUR, start + (i + 1) * 6 * HOUR,
                                      Decimal("25.4")) for i in range(28)]
            source = replace(sample(), intervals=intervals, forecast_updated=start, retrieved_at=start)
            row = calculate_location(self.location, source, date.date())
            self.assertTrue(all(d["snowfall_inches"] == 4 for d in row["daily"]))
            self.assertEqual(row["daily"][0]["period_end"], row["daily"][1]["period_start"])
            self.assertEqual(row["daily"][0]["date"], date.date().isoformat())

    def test_run_and_source_timestamps(self):
        with self.assertRaises(ForecastError):
            build_dataset(self.locations, lambda _: sample(), RUN.replace(tzinfo=None))
        for when in [RUN + HOUR, RUN.replace(tzinfo=None)]:
            with self.assertRaises(ForecastError):
                calculate_location(self.location, replace(sample(), forecast_updated=when), TODAY)

    def test_failed_refresh_preserves_previous_file(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "forecast.json"
            output.write_text('{"previous": true}')
            def fetch(location):
                if location["id"] == "ski-apache":
                    raise ForecastError("Service unavailable")
                return sample()
            with self.assertRaises(ForecastError):
                refresh(output, fetch, RUN)
            self.assertEqual(json.loads(output.read_text()), {"previous": True})
            data = refresh(output, lambda _: sample(), RUN)
            self.assertEqual(json.loads(output.read_text()), data)

    def test_atomic_write_preserves_previous_on_replace_failure(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "forecast.json"
            output.write_text("previous")
            with patch("pathlib.Path.replace", side_effect=OSError):
                with self.assertRaises(OSError):
                    write_dataset(output, {"new": True})
            self.assertEqual(output.read_text(), "previous")
            self.assertEqual(list(output.parent.glob("*.tmp")), [])


if __name__ == "__main__":
    unittest.main()
