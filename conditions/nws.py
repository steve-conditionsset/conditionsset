"""Translate api.weather.gov gridpoint snowfall forecasts into new-snow intervals."""

import json
import re
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path

from conditions.forecast import ForecastError, SnowInterval, SourceForecast
from conditions.retrieval import JsonClient, MissingResource

API = "https://api.weather.gov"
GRID = re.compile(r"https://api\.weather\.gov/gridpoints/([A-Z]{3})/(\d+),(\d+)")
DURATION = re.compile(r"P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?")
MAPPING_AGE = timedelta(days=30)


def timestamp(value):
    try:
        instant = datetime.fromisoformat(value)
        if instant.utcoffset() is not None:
            return instant.astimezone(timezone.utc)
    except (TypeError, ValueError, OverflowError):
        pass
    raise ForecastError("NWS timestamp must include a timezone.")


def parse_interval(record):
    if not isinstance(record, dict) or "value" not in record:
        raise ForecastError("Missing NWS snow value.")
    valid = record.get("validTime")
    if not isinstance(valid, str) or valid.count("/") != 1:
        raise ForecastError("Missing NWS validTime.")
    start, duration = valid.split("/")
    start = timestamp(start)
    parts = DURATION.fullmatch(duration)
    if not parts:
        raise ForecastError("Unsupported NWS interval length.")
    days, hours, minutes, seconds = (int(part or 0) for part in parts.groups())
    try:
        span = timedelta(days=days, hours=hours, minutes=minutes, seconds=seconds)
        end = start + span
    except OverflowError:
        raise ForecastError("Invalid NWS interval length.") from None
    if end <= start:
        raise ForecastError("Invalid NWS interval length.")
    value = record["value"]
    if value is not None:
        if type(value) not in (int, float):
            raise ForecastError("Invalid NWS snow value.")
        value = Decimal(str(value))
        if not value.is_finite() or value < 0:
            raise ForecastError("Invalid NWS snow value.")
        if value and span > timedelta(hours=6):
            raise ForecastError("Ambiguous multi-period NWS snowfall.")
    return SnowInterval(start, end, value)


def properties(response):
    if not isinstance(response, dict) or not isinstance(response.get("properties"), dict):
        raise ForecastError("Invalid NWS response.")
    return response["properties"]


def parse_grid(response, grid_url, location, retrieved_at):
    data = properties(response)
    actual = f"{API}/gridpoints/{data.get('gridId')}/{data.get('gridX')},{data.get('gridY')}"
    if actual != grid_url:
        raise ForecastError("NWS grid does not match the requested cell.")
    layer = data.get("snowfallAmount")
    if not isinstance(layer, dict) or layer.get("uom") != "wmoUnit:mm":
        raise ForecastError("Missing NWS new snowfall in millimeters.")
    values = layer.get("values")
    if not isinstance(values, list) or not values:
        raise ForecastError("Missing NWS snowfall intervals.")
    url = (f"https://forecast.weather.gov/MapClick.php?lat={location['lat']}"
           f"&lon={location['lon']}")
    return SourceForecast("NWS", url, timestamp(data.get("updateTime")), retrieved_at,
                          [parse_interval(record) for record in values],
                          "National Weather Service", "https://www.weather.gov/")


class NWS:
    """Cache only coordinate-to-grid mappings. Recheck changed coordinates and old links."""

    def __init__(self, cache_path=None, client=None):
        self.client = client or JsonClient()
        self.cache_path = Path(cache_path) if cache_path else None
        self.points = {}
        if self.cache_path and self.cache_path.is_file():
            try:
                data = json.loads(self.cache_path.read_text(encoding="utf-8"))
                if isinstance(data, dict):
                    self.points = data
            except (OSError, ValueError):
                pass  # The cache can be rebuilt from the configured coordinates.

    def resolve(self, location, force=False):
        coordinates = f"{location['lat']},{location['lon']}"
        point = self.points.get(location["id"])
        now = datetime.now(timezone.utc)
        if not force and isinstance(point, dict) and point.get("coordinates") == coordinates:
            try:
                age = now - timestamp(point.get("checked_at"))
                url = point.get("url")
                if (timedelta(0) <= age < MAPPING_AGE and isinstance(url, str)
                        and GRID.fullmatch(url) and point.get("timezone") == location["timezone"]):
                    return url
            except ForecastError:
                pass
        data = properties(self.client.get(f"{API}/points/{coordinates}"))
        url = data.get("forecastGridData")
        if not isinstance(url, str) or not GRID.fullmatch(url):
            raise ForecastError("Invalid NWS grid link.")
        if data.get("timeZone") != location["timezone"]:
            raise ForecastError("NWS point timezone differs from the configured timezone.")
        self.points[location["id"]] = {
            "coordinates": coordinates, "url": url,
            "timezone": data["timeZone"], "checked_at": now.isoformat(),
        }
        if self.cache_path:
            self.cache_path.parent.mkdir(parents=True, exist_ok=True)
            self.cache_path.write_text(json.dumps(self.points, indent=2) + "\n", encoding="utf-8")
        return url

    def fetch(self, location):
        url = self.resolve(location)
        try:
            data = self.client.get(url)
        except MissingResource:
            url = self.resolve(location, force=True)
            data = self.client.get(url)
        return parse_grid(data, url, location, datetime.now(timezone.utc))
