"""Common format for provider forecasts. Only physical new snowfall belongs here."""

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from zoneinfo import ZoneInfo

TIMEZONE = ZoneInfo("America/Denver")
DAYS = 7
MM_PER_INCH = Decimal("25.4")
UTC = timezone.utc


class ForecastError(ValueError):
    """A source cannot provide a trustworthy forecast."""


@dataclass(frozen=True)
class SnowInterval:
    """Total new snow depth in millimeters over [start, end). None means unknown."""

    start: datetime
    end: datetime
    snow_mm: Decimal | None


@dataclass(frozen=True)
class SourceForecast:
    provider: str
    url: str | None
    forecast_updated: datetime
    retrieved_at: datetime
    intervals: list[SnowInterval]
    provider_name: str = ""
    provider_url: str | None = None


def day_start(date):
    # Fixed 06 UTC keeps the four six-hour intervals intact through both DST changes.
    # Label by the Mountain date containing the middle of the interval.
    return datetime(date.year, date.month, date.day, 6, tzinfo=UTC)


def daily_total(date, intervals, zone):
    start = day_start(date)
    end = start + timedelta(days=1)
    unavailable = {"date": date.isoformat(), "coverage": "unavailable",
                   "period_start": None, "period_end": None, "snowfall_inches": None}
    first = last = None
    amount = Decimal(0)
    for block in intervals:
        if block.end <= start or block.start >= end or block.snow_mm is None:
            continue
        left = max(start, block.start)
        right = min(end, block.end)
        # A zero can span days. Never estimate a fraction of a positive amount.
        if block.snow_mm and (left != block.start or right != block.end):
            return unavailable
        if last is not None and left != last:
            return unavailable  # A gap inside the reported period is ambiguous.
        first = first or left
        last = right
        amount += block.snow_mm
    if first is None:
        return unavailable
    return {
        "date": date.isoformat(),
        "coverage": "complete" if first == start and last == end else "partial",
        "period_start": first.astimezone(zone).isoformat(),
        "period_end": last.astimezone(zone).isoformat(),
        "snowfall_inches": float(amount / MM_PER_INCH),
    }


def calculate_location(location, source, today):
    zone = ZoneInfo(location["timezone"])
    if source.forecast_updated.utcoffset() is None or source.retrieved_at.utcoffset() is None:
        raise ForecastError("Missing source timezone.")
    if source.forecast_updated > source.retrieved_at + timedelta(minutes=5):
        raise ForecastError("Future forecast issue time.")
    if any(block.start.utcoffset() is None or block.end.utcoffset() is None
           for block in source.intervals):
        raise ForecastError("Missing interval timezone.")
    intervals = sorted(source.intervals, key=lambda block: block.start)
    previous = None
    for block in intervals:
        if block.end <= block.start or (previous is not None and block.start < previous):
            raise ForecastError("Invalid or overlapping forecast intervals.")
        if block.snow_mm is not None and (not block.snow_mm.is_finite() or block.snow_mm < 0):
            raise ForecastError("Invalid new snowfall.")
        previous = block.end
    daily = [daily_total(today + timedelta(days=i), intervals, zone) for i in range(DAYS)]
    if not any(day["coverage"] == "complete" for day in daily):
        raise ForecastError("No complete forecast periods available.")
    fields = ("id", "name", "short_name", "state", "country", "timezone", "snowfall_thresholds")
    return {
        **{field: location[field] for field in fields},
        "source": {
            "provider": source.provider,
            "provider_name": source.provider_name or source.provider,
            "provider_url": source.provider_url,
            "url": source.url,
            "forecast_updated": source.forecast_updated.isoformat(),
            "retrieved_at": source.retrieved_at.isoformat(),
        },
        "daily": daily,
    }


def build_dataset(locations, fetch, generated_at):
    """Freeze the board's Mountain date once. Keep geographic configuration order."""
    if generated_at.utcoffset() is None:
        raise ForecastError("Generation time must include a timezone.")
    today = generated_at.astimezone(TIMEZONE).date()
    results = []
    for location in locations:
        try:
            results.append(calculate_location(location, fetch(location), today))
        except ForecastError as error:
            raise ForecastError(f"{location['id']}: {error}") from None
    return {
        "schema_version": 3,
        "generated_at": generated_at.isoformat(),
        "timezone": TIMEZONE.key,
        "evaluation_start": today.isoformat(),
        "evaluation_end": (today + timedelta(days=DAYS - 1)).isoformat(),
        "locations": results,
    }
