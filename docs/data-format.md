# Conditions Set forecast JSON, version 3

The browser reads a single static `data/forecast.json` file. The job fixes the
Mountain date once. Every timestamp includes a UTC offset. Dates use YYYY-MM-DD.

| Snapshot field | Meaning |
| --- | --- |
| `schema_version` | Integer 3. Previous estimates lack the required new-snow definition and coverage. |
| `generated_at` | Run start time |
| `timezone` | Board timezone, currently America/Denver |
| `evaluation_start`, `evaluation_end` | Local date of the run through six days later, inclusive |
| `locations` | Twelve rows in configured geographic order |
| `example` | True only for the fictional preview |

## Locations and provenance

Each record has `id`, `name`, `short_name`, `state`, `country`, `timezone`,
`snowfall_thresholds`, `source` and `daily`. The configuration supplies names,
geographic order and thresholds. Internal grid lookups stay outside this file.

Each `source` has a `provider` code, `provider_name`, `provider_url`, the forecast
link `url`, `forecast_updated` for the provider grid update and `retrieved_at` for
when we received it. Links use HTTPS or null. The header shows the most recent
retrieval. The detail strip shows the source update. A timestamp older than
36 hours triggers the stale notice.

## Seven daily records

| Field | Meaning |
| --- | --- |
| `date` | Mountain date containing the middle of the forecast window |
| `snowfall_inches` | Unrounded depth of newly fallen snow forecast over the stated period, or null |
| `coverage` | `complete`, `partial` or `unavailable` |
| `period_start`, `period_end` | Actual covered interval, inclusive start and exclusive end. Both are null when unavailable. |

A target window starts at 06:00 UTC on the label date and lasts 24 hours.
This runs from 11 PM the previous night to 11 PM on the date shown in winter,
and from midnight through the next midnight in summer. Times can have different
offsets on clock-change weekends. UTC arithmetic preserves intact six-hour blocks.

A partial record covers a contiguous subset of known hours. The date header gets
an asterisk if every location is partial. Otherwise individual cells get marks.
An internal gap, no usable data or a positive amount that cannot be divided at
a boundary yields an unavailable record and a dash. A valid zero represents
zero new snow during the covered hours.

## Provider interface

Implement `fetch(location)` returning a `SourceForecast` and register the adapter
in `conditions/refresh.py`. Each `SnowInterval` provides offset-aware start and end
times plus the decimal depth of new snow in millimeters, or null for missing data.
Liquid equivalents, precipitation rates and existing snow depth cannot substitute.
The shared processor checks for overlaps, sums the amounts and divides by 25.4 once.

The NWS adapter uses the [gridpoint API](https://weather-gov.github.io/api/gridpoints)
and [NDFD snow definition](https://digital.weather.gov/staticpages/definitions.php).
It reads `snowfallAmount` in millimeters and parses actual validity intervals.
A fetch failure, invalid units or amounts, an ambiguous multi-period snowfall
total or a location without a complete day prevents snapshot replacement.
Two-day totals, signals and clearing fields are no longer required.
