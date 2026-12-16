# Daily snowfall grid — forecast JSON version 2

The Python refresh atomically replaces `site/data/forecast.json` after validating
all twelve locations. The browser reads that same-origin static file. A missing
or incompatible snapshot displays an unavailable state. A failed refresh leaves
the previous snapshot intact. The browser warns when the run is over 36 hours old.

| Field | Type | Meaning |
| --- | --- | --- |
| `schema_version` | integer | `2` |
| `generated_at` | string | ISO 8601 run start time with offset |
| `timezone` | string | `America/Denver` |
| `evaluation_start` | string | Local run date, YYYY-MM-DD |
| `evaluation_end` | string | Start plus six calendar days |
| `locations` | array | Twelve areas, sorted by two-day total descending and then name |

Every location retains all V1 fields and adds `daily`. A V1 snapshot lacks
the daily breakdown and cannot be shown in this view.

| Field | Type | Meaning |
| --- | --- | --- |
| `id`, `name`, `state` | strings | Stable area identifier, full area name and state abbreviation |
| `daily` | array | Seven consecutive entries in date order from evaluation start through end |
| `daily[].date` | string | Mountain calendar date, YYYY-MM-DD |
| `daily[].snowfall_inches` | number | Daily forecast millimeters divided by 25.4 without display rounding |
| `storm_start`, `storm_end` | strings | Dates of the earliest maximum adjacent pair |
| `snowfall_inches` | number | Two-day millimeter total divided by 25.4 |
| `signal` | string | V1 two-day category, green, yellow or neutral |
| `bluebird_date` | string or null | Qualifying day following the green window, possibly beyond the grid |

A missing provider snow field in a valid daily record means zero. Missing dates,
duplicate dates and invalid amounts fail validation. The browser requires all
seven dated entries for every configured area. The grid ignores two-day summaries
and preserves geographic order independently of the JSON array order.

The presentation rules in `site/display.mjs` map IDs to short labels and
thresholds. Below 1 inch, positive snowfall uses a snowflake. From 1 inch,
size increases at 2, 6 and 12 inches for most areas. La Sal Mountains,
Ski Santa Fe and Ski Apache use small at 1, medium at 2 and large at 6.
These thresholds apply before whole-inch rounding. Selection shows the
amount to tenths, using hundredths or a less-than sign when rounding up
would cross a threshold. Trace amounts below 0.1 inch read as `<0.1″`.

Only the fictional preview sets `example: true`. The forecast contains no
coordinates, credentials, raw responses or user data.
